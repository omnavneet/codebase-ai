package com.codebaseai.backend.service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;

import com.codebaseai.backend.model.ProjectFile;
import com.codebaseai.backend.service.chunking.Language;
import com.codebaseai.backend.service.chunking.ParsedFile;
import com.codebaseai.backend.service.chunking.SourceLines;

/** A static call graph for one published snapshot. IDs are local to the response. */
public final class ProjectFlows {
    public record Graph(List<Node> nodes, boolean partial) {}
    public record Node(int id, UUID fileId, String path, int startLine, int endLine,
                       String name, String layer, String inputs, String output, String route, List<Edge> calls) {}
    public record Edge(int target, int line, String label) {}

    private static final Pattern BASE = Pattern.compile("@RequestMapping\\(\\s*(?:(?:value|path)\\s*=\\s*)?\"([^\"]*)\"");
    private static final Pattern HANDLER = Pattern.compile(
            "^\\s*@(?:(Get|Post|Put|Delete|Patch)Mapping|\\w+\\.(get|post|put|delete|patch))\\b"
            + "(?:\\(\\s*(?:(?:value|path)\\s*=\\s*)?[\"']([^\"']*)[\"'])?");
    private static final Pattern REQUEST = Pattern.compile(
            "\\b(fetch|\\w+\\.(get|post|put|delete|patch))\\s*(?:<[^;()]*>)?\\s*\\(\\s*[\"'\u0060](/[^\"'\u0060\\s]*)[\"'\u0060]");
    private static final Pattern EXPRESS = Pattern.compile(
            "^(?:app|router)\\.(get|post|put|delete|patch)\\(\\s*[\"'](/[^\"']*)[\"']\\s*,\\s*(\\w+)\\s*\\)");
    private static final Pattern SINGLE_ARGUMENT = Pattern.compile(
            "^(?:export\\s+)?(?:const|let|var)\\s+\\w+\\s*=\\s*(?:async\\s+)?([\\w$]+)\\s*=>");
    private static final Pattern FETCH_METHOD = Pattern.compile("\\bmethod\\s*:\\s*['\"]([A-Za-z]+)['\"]");
    private static final Pattern PARAM = Pattern.compile("\\$?\\{[^}]+}|:[\\w]+|<[^>]+>");
    private static final Pattern RETURN = Pattern.compile("^\\s*return\\s+(.+)");

    private final List<Node> nodes = new ArrayList<>();
    private final Map<String, Node> targets = new HashMap<>();
    private final Set<String> ambiguous = new HashSet<>();
    private final List<Runnable> pending = new ArrayList<>();
    private boolean partial;

    static Graph build(List<ProjectFile> files, Function<ProjectFile, String> read) {
        ProjectFlows graph = new ProjectFlows();
        // Bound synchronous work on large imports and report incomplete coverage.
        long remaining = 12L * 1024 * 1024;
        int count = 0;
        for (ProjectFile file : files.stream().sorted(Comparator.comparing(ProjectFile::getPath)).toList()) {
            Language language = Language.fromPath(file.getPath());
            if (!language.supportsSymbols()) continue;
            if (++count > 2000 || file.getSizeBytes() == null || file.getSizeBytes() > remaining
                    || graph.nodes.size() >= 10000 || graph.pending.size() >= 50000) {
                graph.partial = true;
                continue;
            }
            remaining -= file.getSizeBytes();
            graph.scan(file, language, read.apply(file));
        }
        graph.pending.forEach(Runnable::run);
        for (Node node : graph.nodes) {
            node.calls().sort(Comparator.comparing((Edge edge) -> graph.nodes.get(edge.target()).route() == null)
                    .thenComparingInt(Edge::line));
        }
        return new Graph(graph.nodes, graph.partial);
    }

    private void register(String key, Node node) {
        if (targets.putIfAbsent(key, node) != null) ambiguous.add(key);
    }

    private Node unique(String key) {
        return ambiguous.contains(key) ? null : targets.get(key);
    }

    private void scan(ProjectFile file, Language language, String source) {
        var parsed = CodeChunkingService.scannerFor(language).parse(source, file.getPath());
        var lines = SourceLines.split(source);
        boolean web = language == Language.TSX || language == Language.TYPESCRIPT || language == Language.JAVASCRIPT;
        String scope = (web ? "js" : language.getId()) + ":";
        String base = "";
        Map<Integer, Node> owners = new HashMap<>();
        for (var symbol : parsed.symbols()) {
            if (nodes.size() >= 10000) {
                partial = true;
                break;
            }
            int start = symbol.startLine();
            if (symbol.kind().equals(ParsedFile.BLOCK_CLASS)) {
                var prefix = BASE.matcher(SourceLines.contentOf(lines, Math.max(1, start - 6), start));
                base = prefix.find() ? prefix.group(1) : "";
                continue;
            }
            if (!symbol.kind().equals(ParsedFile.BLOCK_FUNCTION) && !symbol.kind().equals(ParsedFile.BLOCK_METHOD)) continue;
            // Python symbol ranges include decorators. Only the body can contain outgoing calls.
            int declaration = start;
            while (declaration < symbol.endLine() && lines.get(declaration - 1).stripLeading().startsWith("@")) {
                declaration++;
            }
            String route = handler(lines, declaration, base);
            String parent = symbol.parentSymbol();
            String name = (parent == null ? "" : parent + ".") + symbol.name();
            String layer = route != null ? "API" : language == Language.TSX ? "Web" : web ? "JS / TS" : "Backend";
            String head = SourceLines.contentOf(lines, declaration, Math.min(declaration + 12, symbol.endLine())).strip();
            if (head.length() > 1500) head = head.substring(0, 1500);
            int open = head.indexOf('(', Math.max(0, head.indexOf(symbol.name())));
            int close = closingParen(head, open);
            String inputs = close < 0 ? null : head.substring(open + 1, close).replaceAll("\\s+", " ").strip();
            var single = SINGLE_ARGUMENT.matcher(head);
            if (web && single.find()) inputs = single.group(1);
            String output = output(language, symbol, head, close, lines);
            Node node = new Node(nodes.size(), file.getId(), file.getPath(), start, symbol.endLine(),
                    name, layer, inputs, output, route, new ArrayList<>());
            nodes.add(node);
            register(scope + symbol.name(), node);
            register(file.getId() + ":" + symbol.name(), node);
            if (parent != null) register(scope + parent.toLowerCase(Locale.ROOT) + "." + symbol.name(), node);
            if (route != null) register(normalize(route), node);
            for (int line = web ? declaration : declaration + 1; line <= node.endLine(); line++) owners.put(line, node);
        }
        for (var ref : parsed.references()) {
            if (pending.size() >= 50000) {
                partial = true;
                break;
            }
            Node owner = owners.get(ref.line());
            if (owner == null || ref.dynamic() || !ParsedFile.KIND_CALL.equals(ref.kind())) continue;
            pending.add(() -> connect(owner, scope, ref));
        }
        if (web) {
            for (int line = 1; line <= lines.size(); line++) {
                if (nodes.size() >= 10000 || pending.size() >= 50000) {
                    partial = true;
                    break;
                }
                String text = lines.get(line - 1).strip();
                if (!text.contains(".") && !text.contains("fetch")) continue;
                if (text.startsWith("//") || text.startsWith("*") || text.startsWith("/*")) continue;
                var express = EXPRESS.matcher(text);
                if (express.find()) {
                    String route = express.group(1).toUpperCase(Locale.ROOT) + " " + express.group(2);
                    Node endpoint = new Node(nodes.size(), file.getId(), file.getPath(), line, line,
                            express.group(3) + " route", "API", null, null, route, new ArrayList<>());
                    nodes.add(endpoint);
                    register(normalize(route), endpoint);
                    var call = new ParsedFile.Reference(line, express.group(3), ParsedFile.KIND_CALL, false, null);
                    pending.add(() -> connect(endpoint, scope, call));
                    continue;
                }
                if (text.startsWith("router.") || text.startsWith("app.")) continue;
                String snippet = SourceLines.contentOf(lines, line, Math.min(line + 4, lines.size())).stripLeading();
                var request = REQUEST.matcher(snippet);
                if (!request.find() || request.start() >= text.length()) continue;
                String verb = request.group(2);
                if (verb == null) {
                    // A later fetch in the lookahead window can use a different verb.
                    int end = closingParen(snippet, snippet.indexOf('(', request.start()));
                    var method = FETCH_METHOD.matcher(snippet).region(request.end(), end < request.end() ? snippet.length() : end);
                    verb = method.find() ? method.group(1) : "GET";
                }
                String route = verb.toUpperCase(Locale.ROOT) + " " + request.group(3).split("[?#]", 2)[0];
                Node owner = owners.get(line);
                if (owner == null) {
                    owner = new Node(nodes.size(), file.getId(), file.getPath(), line, line,
                            request.group(1), "Web", request.group(3), null, null, new ArrayList<>());
                    nodes.add(owner);
                }
                linkRequest(owner, line, route);
            }
        }
    }

    private void linkRequest(Node owner, int line, String route) {
        pending.add(() -> {
            Node target = unique(normalize(route));
            if (target == null && !ambiguous.contains(normalize(route)) && !route.contains(" /api/")) {
                target = unique(normalize(route.replace(" /", " /api/")));
            }
            if (target != null) owner.calls().add(new Edge(target.id(), line, target.route()));
        });
    }

    private void connect(Node owner, String scope, ParsedFile.Reference ref) {
        String raw = ref.toName();
        int dot = raw.lastIndexOf('.');
        String name = raw.substring(dot + 1);
        String receiver = raw.substring(0, Math.max(dot, 0)).toLowerCase(Locale.ROOT);
        Node target = dot < 0 || receiver.equals("self") || receiver.equals("this")
                ? unique(owner.fileId() + ":" + name) : unique(scope + receiver + "." + name);
        if (target == null && !ambiguous.contains(owner.fileId() + ":" + name)) target = unique(scope + name);
        if (target != null) owner.calls().add(new Edge(target.id(), ref.line(), raw + "()"));
    }

    private static String normalize(String route) {
        return PARAM.matcher(route).replaceAll("{}").replaceAll("/{2,}", "/").replaceFirst("(?<=.)/$", "");
    }

    private static String handler(List<String> lines, int start, String base) {
        for (int i = start - 2; i >= Math.max(0, start - 9); i--) {
            String line = lines.get(i).strip();
            if (!line.startsWith("@")) break;
            var match = HANDLER.matcher(line);
            if (match.find()) {
                String method = match.group(1) == null ? match.group(2) : match.group(1);
                String path = match.group(3) == null ? "" : match.group(3);
                return method.toUpperCase(Locale.ROOT) + " " + ("/" + base + "/" + path).replaceAll("/{2,}", "/");
            }
        }
        return null;
    }

    private static int closingParen(String text, int open) {
        if (open < 0) return -1;
        int depth = 1;
        for (int i = open + 1; i < text.length(); i++) {
            if (text.charAt(i) == '(') depth++;
            if (text.charAt(i) == ')' && --depth == 0) return i;
        }
        return -1;
    }

    private static String output(Language language, ParsedFile.Symbol symbol, String head, int close, List<String> lines) {
        if (language == Language.JAVA && head.contains(symbol.name() + "(")) {
            String prefix = head.substring(0, head.indexOf(symbol.name() + "(")).strip();
            if (!prefix.isEmpty()) return prefix.replaceFirst("^(?:(?:public|private|protected|static|final|synchronized)\\s+)+", "");
        }
        if (symbol.startLine() == symbol.endLine() && (SINGLE_ARGUMENT.matcher(head).find()
                || (close >= 0 && head.substring(close + 1).stripLeading().startsWith("=>")))) {
            int arrow = SINGLE_ARGUMENT.matcher(head).find() ? head.indexOf("=>") : head.indexOf("=>", close);
            String body = head.substring(arrow + 2).strip().replaceFirst(";$", "");
            if (!body.isEmpty() && !body.startsWith("{") && body.length() <= 160) return body;
        }
        if (close >= 0) {
            String tail = head.substring(close + 1).split("[{\\n]", 2)[0].strip();
            if (tail.startsWith("->")) return tail.substring(2).replaceFirst(":$", "").strip();
            if (tail.startsWith(":") && tail.length() > 1) return tail.substring(1).replaceFirst("\\s*=>$", "").strip();
            if (language == Language.GO && !tail.isEmpty()) return tail;
        }
        for (int i = symbol.startLine(); i < symbol.endLine(); i++) {
            var result = RETURN.matcher(lines.get(i));
            if (result.matches()) {
                String value = result.group(1).strip().replaceFirst(";$", "");
                if (value.equals("(") || value.equals("{")) return null;
                return value.length() > 160 ? value.substring(0, 160) + "…" : value;
            }
        }
        return null;
    }
}
