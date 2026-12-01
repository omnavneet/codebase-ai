package com.codebaseai.backend.service.chunking;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class BraceScannerTest {
    @Test
    void indexesMultilineJavaMethodDeclarationsWithTheirFullRange() {
        String content = """
                public class ProjectController {
                    @PostMapping("/upload")
                    public ResponseEntity<IndexingJobResponse> uploadZip(
                            @PathVariable UUID projectId,
                            @RequestParam("file") MultipartFile file) throws IOException {
                        return service.uploadZip(projectId, file);
                    }
                }
                """;

        var parsed = new BraceScanner(Language.JAVA).parse(content, "ProjectController.java");

        assertThat(parsed.symbols()).contains(new ParsedFile.Symbol("uploadZip", "method", "ProjectController",
                3, 7, "public ResponseEntity<IndexingJobResponse> uploadZip("));
    }

    @Test
    void indexesInlineAndGenericJavaOverloads() {
        String content = """
                public class Publisher {
                    public boolean publish() { return false; }
                    public <T> boolean publish(T value) {
                        return value != null;
                    }
                }
                """;

        var parsed = new BraceScanner(Language.JAVA).parse(content, "Publisher.java");

        assertThat(parsed.symbols()).filteredOn(symbol -> symbol.name().equals("publish"))
                .extracting(ParsedFile.Symbol::startLine).containsExactly(2, 3);
    }

    @Test
    void preservesClassBodiesAfterAnAnnotationWithBraces() {
        String content = """
                @SuppressWarnings({}) class Fixture
                {
                    public void run() {}
                }
                """;

        var parsed = new BraceScanner(Language.JAVA).parse(content, "Fixture.java");

        assertThat(parsed.symbols()).extracting(ParsedFile.Symbol::name).containsExactly("Fixture", "run");
        assertThat(parsed.symbols().get(1).endLine()).isEqualTo(3);
    }
}
