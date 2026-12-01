package com.codebaseai.backend.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import com.codebaseai.backend.model.ProjectFile;

public interface ProjectFileRepository extends JpaRepository<ProjectFile, UUID> {
    List<ProjectFile> findByProjectId(UUID projectId);

    List<ProjectFile> findByProjectIdAndGenerationId(UUID projectId, UUID generationId);

    List<ProjectFile> findTop2ByProjectIdAndGenerationIdAndPath(UUID projectId, UUID generationId, String path);

    @Query(value = """
            SELECT f.* FROM files f
            JOIN published_generations g ON g.project_id = f.project_id AND g.generation_id = f.generation_id
            WHERE f.project_id = :projectId AND f.id IN (:fileIds)
            """, nativeQuery = true)
    List<ProjectFile> findPublishedFiles(@Param("projectId") UUID projectId, @Param("fileIds") Collection<UUID> fileIds);

    List<ProjectFile> findByProjectIdAndGenerationIdAndPathIn(UUID projectId, UUID generationId, Collection<String> paths);

    @Transactional
    @Modifying
    @Query("delete from ProjectFile f where f.projectId = :projectId and f.generationId = :generationId")
    void deleteByProjectIdAndGenerationId(@Param("projectId") UUID projectId,
                                          @Param("generationId") UUID generationId);

    @Transactional
    @Modifying
    @Query("delete from ProjectFile f where f.projectId = :projectId")
    void deleteByProjectId(@Param("projectId") UUID projectId);
}
