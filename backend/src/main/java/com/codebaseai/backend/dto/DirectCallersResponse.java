package com.codebaseai.backend.dto;

import java.util.List;
import java.util.UUID;

public record DirectCallersResponse(UUID generationId, String status, List<Site> callers, List<Site> unresolved,
                                    int skippedFiles, boolean truncated) {
    public record Site(UUID fileId, String path, int line, int column, String preview, String call,
                       String fromSymbol, String reason) {}
}
