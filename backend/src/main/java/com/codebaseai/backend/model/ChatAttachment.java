package com.codebaseai.backend.model;

import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

@Embeddable
public record ChatAttachment(
        @Column(name = "attachment_file_id") UUID fileId,
        @Column(name = "attachment_start_line") Integer startLine,
        @Column(name = "attachment_end_line") Integer endLine) {
    @JsonCreator
    public static ChatAttachment fromJson(@JsonProperty("fileId") UUID fileId,
            @JsonProperty("startLine") JsonNode startLine, @JsonProperty("endLine") JsonNode endLine) {
        return new ChatAttachment(fileId, lineNumber(startLine), lineNumber(endLine));
    }

    private static Integer lineNumber(JsonNode node) {
        return node != null && node.isIntegralNumber() && node.canConvertToInt() ? node.intValue() : null;
    }
}
