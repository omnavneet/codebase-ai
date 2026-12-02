package com.codebaseai.backend.dto;

import java.util.UUID;

import com.codebaseai.backend.model.CodeSymbol;

public record FileSymbolResponse(UUID id, String name, String parentSymbol, int startLine, int endLine) {
    public static FileSymbolResponse from(CodeSymbol symbol) {
        return new FileSymbolResponse(symbol.getId(), symbol.getName(), symbol.getParentSymbol(),
                symbol.getStartLine(), symbol.getEndLine());
    }
}
