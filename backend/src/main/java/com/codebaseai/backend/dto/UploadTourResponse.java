package com.codebaseai.backend.dto;

import java.util.List;
import java.util.UUID;

public record UploadTourResponse(UUID generationId, List<Stop> stops) {
    public record Stop(UUID fileId, String path, int startLine, int endLine) {}
}
