package com.codebaseai.backend.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import com.codebaseai.backend.model.CodeSymbol;

public interface CodeSymbolRepository extends JpaRepository<CodeSymbol, UUID> {

    List<CodeSymbol> findByProjectIdAndFileIdOrderByStartLineAscIdAsc(UUID projectId, UUID fileId);

    boolean existsByIdAndProjectIdAndFileId(UUID id, UUID projectId, UUID fileId);

    List<CodeSymbol> findTop2ByProjectIdAndFileIdAndKindAndParentSymbolAndName(
            UUID projectId, UUID fileId, String kind, String parentSymbol, String name);

    @Transactional
    @Modifying
    @Query("delete from CodeSymbol s where s.projectId = :projectId")
    void deleteByProjectId(@Param("projectId") UUID projectId);
}
