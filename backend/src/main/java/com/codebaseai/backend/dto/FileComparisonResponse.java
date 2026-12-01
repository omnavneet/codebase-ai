package com.codebaseai.backend.dto;

import java.util.List;
import java.util.UUID;

public record FileComparisonResponse(UUID currentGenerationId, List<FileComparison> files) {
    public record FileComparison(UUID requestedFileId, Status status, String path, UUID originalGenerationId,
                                 UUID originalFileId, UUID currentFileId) {}

    public enum Status { CHANGED, REMOVED, UNCHANGED, VERSION_UNAVAILABLE }
}
