import ast
from collections import defaultdict


FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
DEFINITIONS = (*FUNCTIONS, ast.ClassDef)
EXPRESSION_SCOPES = (ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)
DYNAMIC_LOOKUPS = {"getattr", "setattr", "eval", "exec", "globals", "locals", "import_module", "__import__"}


class Scope(ast.NodeVisitor):
    def __init__(self, node, parent=None):
        self.node = node
        self.parent = parent
        self.direct = set(node.body)
        self.bindings = defaultdict(list)
        self.wildcard = False
        self.reassigned_outside_scope = set()
        self.calls = []
        self.children = []
        if isinstance(node, FUNCTIONS):
            args = node.args
            for arg in [*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg]:
                if arg:
                    self.bindings[arg.arg].append((arg, None))
        for statement in node.body:
            self.visit(statement)

    def visit(self, node):
        if isinstance(node, DEFINITIONS):
            self.bindings[node.name].append((node, None))
            self.children.append(node)
            body = set(node.body)
            children = (child for child in ast.iter_child_nodes(node) if child not in body)
            self.calls.extend((call, True) for child in children for call in ast.walk(child)
                              if isinstance(call, ast.Call))
            return
        if isinstance(node, EXPRESSION_SCOPES):
            for child in ast.walk(node):
                if isinstance(child, ast.Call):
                    self.calls.append((child, True))
                if isinstance(child, ast.NamedExpr):
                    self.visit(child.target)
            return
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            for alias in node.names:
                if alias.name == "*":
                    self.wildcard = True
                else:
                    self.bindings[alias.asname or alias.name.split(".")[0]].append((node, alias))
        elif isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Store, ast.Del)):
            self.bindings[node.id].append((node, None))
        elif isinstance(node, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar, ast.MatchMapping)):
            name = node.rest if isinstance(node, ast.MatchMapping) else node.name
            if name:
                self.bindings[name].append((node, None))
        elif isinstance(node, (ast.Global, ast.Nonlocal)):
            self.reassigned_outside_scope.update(node.names)
        elif isinstance(node, ast.Call):
            self.calls.append((node, isinstance(self.node, ast.ClassDef)))
        self.generic_visit(node)

    def binding(self, name, call):
        scope = self
        while scope is not None:
            bindings = scope.bindings.get(name, ())
            if scope.wildcard or len(bindings) > 1:
                return None, "ambiguous"
            if bindings:
                node, alias = bindings[0]
                if alias is not None or isinstance(node, DEFINITIONS):
                    if node not in scope.direct or (scope is self and
                            (node.end_lineno, node.end_col_offset) > (call.lineno, call.col_offset)):
                        return None, "ambiguous"
                    return (node, alias), None
                return None, "dynamic"
            scope = scope.parent
        return None, None


def scopes_for(tree):
    scopes = [Scope(tree)]
    for scope in scopes:
        parent = scope.parent if isinstance(scope.node, ast.ClassDef) else scope
        scopes.extend(Scope(node, parent) for node in scope.children)
    return scopes


def module_paths(paths):
    modules = defaultdict(set)
    for path in paths:
        parts = path.removesuffix(".py").split("/")
        if parts[-1] == "__init__":
            parts.pop()
        if parts and all(part.isidentifier() for part in parts):
            modules[tuple(parts)].add(path)
            if parts[0] == "src" and len(parts) > 1:
                modules[tuple(parts[1:])].add(path)
    return modules


def import_paths(module, level, path, modules):
    if not level:
        return modules.get(module, ())
    parts = path.split("/")
    if level >= len(parts):
        return ()
    qualified = tuple(parts[:-level]) + module
    base = "/".join(qualified)
    return modules.get(qualified, set()) & {base + ".py", base + "/__init__.py"}


def is_target_import(node, alias, attributes, path, modules, target_path, target_name):
    if isinstance(node, ast.Import):
        module = tuple(alias.name.split("."))
        expected = (target_name,) if alias.asname else (*module[1:], target_name)
        if attributes != expected:
            return None
        candidates = import_paths(module, 0, path, modules)
    else:
        module = tuple(node.module.split(".")) if node.module else ()
        if not attributes and alias.name == target_name:
            candidates = import_paths(module, node.level, path, modules)
        elif attributes == (target_name,):
            candidates = import_paths((*module, alias.name), node.level, path, modules)
        else:
            return None
    if target_path in candidates:
        return "resolved" if len(candidates) == 1 else "ambiguous"
    return None


def classify_call(scope, call, unsupported, path, modules, target_path, target, stable, reassigned):
    function = call.func
    attributes = []
    while isinstance(function, ast.Attribute):
        attributes.append(function.attr)
        function = function.value
    if not isinstance(function, ast.Name) or unsupported:
        return "dynamic"
    binding, uncertain = scope.binding(function.id, call)
    if function.id in reassigned:
        return "ambiguous"
    if uncertain:
        return uncertain
    if binding is None:
        if attributes or function.id in DYNAMIC_LOOKUPS:
            return "dynamic"
        return "ambiguous" if function.id == target.name else None
    node, alias = binding
    if alias is None:
        if node is target and not attributes:
            return "resolved" if stable else "ambiguous"
        return "dynamic" if attributes else None
    status = is_target_import(node, alias, tuple(reversed(attributes)), path, modules, target_path, target.name)
    if status == "resolved" and not stable:
        return "ambiguous"
    return status or ("dynamic" if attributes and attributes[0] in DYNAMIC_LOOKUPS else None)


def call_sites(scopes, text, path, file_id, modules, target_path, target, stable):
    previews = [line.strip()[:240] for line in text.split("\n")]
    encoded_lines = text.encode("utf-8").split(b"\n")
    reassigned = set().union(*(scope.reassigned_outside_scope for scope in scopes))
    seen = set()
    for scope in scopes:
        for call, unsupported in scope.calls:
            status = classify_call(scope, call, unsupported, path, modules, target_path, target, stable, reassigned)
            key = (status, call.lineno, call.col_offset)
            if status and key not in seen:
                seen.add(key)
                function = call.func
                end = function.col_offset + 240
                if function.lineno == function.end_lineno:
                    end = min(end, function.end_col_offset)
                label = encoded_lines[function.lineno - 1][function.col_offset:end]
                yield status, {
                    "fileId": file_id,
                    "path": path,
                    "line": call.lineno,
                    "column": call.col_offset + 1,
                    "preview": previews[call.lineno - 1],
                    "call": label.decode("utf-8", errors="ignore"),
                    "fromSymbol": getattr(scope.node, "name", None),
                }
