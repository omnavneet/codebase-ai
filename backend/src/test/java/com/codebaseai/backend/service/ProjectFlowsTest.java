package com.codebaseai.backend.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.codebaseai.backend.model.ProjectFile;

class ProjectFlowsTest {
    private ProjectFile file(String path) {
        var file = new ProjectFile();
        file.setPath(path);
        file.setId(UUID.randomUUID());
        file.setSizeBytes(500);
        return file;
    }

    @Test
    void connectsTemplateRequestsToHandlersAndTheirServiceCalls() {
        var files = Map.of(file("Page.tsx"), """
                export async function show(id: string): Promise<Item> {
                    return apiClient.get<Item>(
                        `/items/${id}`
                    );
                }
                """, file("Controller.java"), """
                @RequestMapping("/api/items")
                public class Controller {
                    @GetMapping("/{id}")
                    public Item getItem(@PathVariable("id") String id) {
                        return catalog.load(id);
                    }
                }
                """, file("Catalog.java"), """
                public class Catalog {
                    public Item load(String id) {
                        return null;
                    }
                }
                """);
        var graph = ProjectFlows.build(List.copyOf(files.keySet()), files::get);
        assertThat(graph.partial()).isFalse();
        var nodes = graph.nodes();
        assertThat(nodes).extracting(ProjectFlows.Node::name).containsExactly("Catalog.load", "Controller.getItem", "show");
        assertThat(nodes.get(2).inputs()).isEqualTo("id: string");
        assertThat(nodes.get(2).output()).isEqualTo("Promise<Item>");
        assertThat(nodes.get(2).calls()).containsExactly(new ProjectFlows.Edge(1, 2, "GET /api/items/{id}"));
        assertThat(nodes.get(1).calls()).containsExactly(new ProjectFlows.Edge(0, 5, "catalog.load()"));
        assertThat(nodes.get(1).output()).isEqualTo("Item");
    }

    @Test
    void connectsExpressRoutesAndKeepsRealRecursion() {
        var files = Map.of(file("api.ts"), """
                router.get('/items/:id', getItem);
                function getItem(req, res) {
                    return res.json(read(req.params.id));
                }
                function read(id) {
                    return read(id);
                }
                """, file("ui.tsx"), """
                function load(id) {
                    return fetch(`/items/${id}`);
                }
                """);
        var nodes = ProjectFlows.build(List.copyOf(files.keySet()), files::get).nodes();
        assertThat(nodes).extracting(ProjectFlows.Node::name).containsExactly("getItem", "read", "getItem route", "load");
        assertThat(nodes.get(3).calls()).containsExactly(new ProjectFlows.Edge(2, 2, "GET /items/:id"));
        assertThat(nodes.get(2).calls()).containsExactly(new ProjectFlows.Edge(0, 1, "getItem()"));
        assertThat(nodes.get(1).calls()).containsExactly(new ProjectFlows.Edge(1, 6, "read()"));
    }

    @Test
    void keepsAdjacentFetchMethodsAndArrowArgumentsSeparate() {
        var files = Map.of(file("api.py"), """
                @app.get("/items/{id}")
                def read_item(id):
                    return id

                @app.post("/items/{id}")
                def save_item(id):
                    return id
                """, file("client.ts"), """
                const read = id => fetch(`/items/${id}?expand=true`);
                const save = (id) => fetch(`/items/${id}`, {
                    method: "POST"
                });
                """);
        var nodes = ProjectFlows.build(List.copyOf(files.keySet()), files::get).nodes();
        assertThat(nodes.get(2).inputs()).isEqualTo("id");
        assertThat(nodes.get(2).output()).isEqualTo("fetch(`/items/${id}?expand=true`)");
        assertThat(nodes.get(2).calls()).containsExactly(new ProjectFlows.Edge(0, 1, "GET /items/{id}"));
        assertThat(nodes.get(3).calls()).containsExactly(new ProjectFlows.Edge(1, 2, "POST /items/{id}"));
    }

    @Test
    void separatesPythonDecoratorsFromArgumentsAndCalls() {
        var graph = ProjectFlows.build(List.of(file("items.py")), ignored -> """
                @app.get("/items/{id}")
                def item(id: int) -> Item:
                    return lookup(id)

                def lookup(id):
                    return db.get(id)
                """);
        var endpoint = graph.nodes().get(0);
        assertThat(endpoint.route()).isEqualTo("GET /items/{id}");
        assertThat(endpoint.inputs()).isEqualTo("id: int");
        assertThat(endpoint.output()).isEqualTo("Item");
        assertThat(endpoint.calls()).containsExactly(new ProjectFlows.Edge(1, 3, "lookup()"));
    }

    @Test
    void skipsAmbiguousSymbolsAndReportsSkippedFiles() {
        var large = file("big.py");
        large.setSizeBytes(30_000_000);
        var files = Map.of(file("a.py"), "def load():\n    return 1",
                file("b.py"), "def load():\n    return 2",
                file("c.py"), "def run():\n    return load()", large, "");
        var graph = ProjectFlows.build(List.copyOf(files.keySet()), f -> {
            assertThat(f).isNotSameAs(large);
            return files.get(f);
        });
        assertThat(graph.partial()).isTrue();
        assertThat(graph.nodes()).hasSize(3).allMatch(n -> n.calls().isEmpty());
    }
}
