package com.codebaseai.backend.controller;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.codebaseai.backend.dto.CreateProjectRequest;
import com.codebaseai.backend.dto.DirectCallersResponse;
import com.codebaseai.backend.dto.FileComparisonResponse;
import com.codebaseai.backend.dto.FileSymbolResponse;
import com.codebaseai.backend.dto.IndexingJobResponse;
import com.codebaseai.backend.dto.ProjectResponse;
import com.codebaseai.backend.dto.SearchRequest;
import com.codebaseai.backend.dto.ProjectSettingsRequest;
import com.codebaseai.backend.dto.ProjectSettingsResponse;
import com.codebaseai.backend.dto.UploadTourResponse;
import com.codebaseai.backend.model.IndexingJob;
import com.codebaseai.backend.service.IndexingJobService;
import com.codebaseai.backend.service.ProjectFlows;
import com.codebaseai.backend.service.ProjectService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;

@RestController
@RequestMapping("/api/projects")
@RequiredArgsConstructor
public class ProjectController {

    private final ProjectService projectService;
    private final IndexingJobService indexingJobService;

    @PostMapping
    public ResponseEntity<ProjectResponse> createProject(
            @Valid @RequestBody CreateProjectRequest request) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.createProject(userId, request.getName()));
    }

    @GetMapping
    public ResponseEntity<List<ProjectResponse>> getUserProjects() {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getUserProjects(userId));
    }

    @GetMapping("/{projectId}")
    public ResponseEntity<ProjectResponse> getProject(@PathVariable UUID projectId) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getProject(projectId, userId));
    }

    @GetMapping("/{projectId}/settings")
    public ResponseEntity<ProjectSettingsResponse> getSettings(@PathVariable UUID projectId) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getSettings(projectId, userId));
    }

    @PutMapping("/{projectId}/settings")
    public ResponseEntity<ProjectSettingsResponse> updateSettings(
            @PathVariable UUID projectId,
            @Valid @RequestBody ProjectSettingsRequest request) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.updateSettings(projectId, userId, request));
    }

    @DeleteMapping("/{projectId}")
    public ResponseEntity<Void> deleteProject(@PathVariable UUID projectId) {
        UUID userId = getCurrentUserId();
        projectService.deleteProject(projectId, userId);
        return ResponseEntity.ok().build();
    }

    @PostMapping("/{projectId}/upload")
    public ResponseEntity<IndexingJobResponse> uploadZip(
            @PathVariable UUID projectId,
            @RequestParam("file") MultipartFile file,
            Authentication authentication) throws IOException {
        UUID userId = getCurrentUserId(authentication);
        IndexingJob job = projectService.uploadZip(projectId, userId, file);
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(IndexingJobResponse.from(job));
    }

    public record GitHubImportRequest(@NotBlank @Size(max = 512) String url) {}

    @PostMapping("/{projectId}/import/github")
    public ResponseEntity<IndexingJobResponse> importGitHub(
            @PathVariable UUID projectId, @Valid @RequestBody GitHubImportRequest request) throws IOException {
        IndexingJob job = projectService.importGitHub(projectId, getCurrentUserId(), request.url());
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(IndexingJobResponse.from(job));
    }

    @GetMapping("/{projectId}/flows")
    public ResponseEntity<ProjectFlows.Graph> getFlows(@PathVariable UUID projectId) {
        return ResponseEntity.ok(projectService.getFlows(projectId, getCurrentUserId()));
    }

    @GetMapping("/{projectId}/upload-tour")
    public ResponseEntity<UploadTourResponse> getUploadTour(@PathVariable UUID projectId) {
        return ResponseEntity.ok(projectService.getUploadTour(projectId, getCurrentUserId()));
    }

    @GetMapping("/{projectId}/files")
    public ResponseEntity<List<Map<String, Object>>> getProjectFiles(@PathVariable UUID projectId) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getProjectFiles(projectId, userId));
    }

    @GetMapping("/{projectId}/files/{fileId}/content")
    public ResponseEntity<Map<String, String>> getFileContent(
            @PathVariable UUID projectId,
            @PathVariable UUID fileId) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getFileContent(projectId, fileId, userId));
    }

    @GetMapping("/{projectId}/files/{fileId}/symbols")
    public ResponseEntity<List<FileSymbolResponse>> getFileSymbols(
            @PathVariable UUID projectId, @PathVariable UUID fileId) {
        return ResponseEntity.ok(projectService.getFileSymbols(projectId, fileId, getCurrentUserId()));
    }

    @GetMapping("/{projectId}/files/{fileId}/symbols/{declarationId}/callers")
    public ResponseEntity<DirectCallersResponse> getDirectCallers(
            @PathVariable UUID projectId, @PathVariable UUID fileId, @PathVariable UUID declarationId) {
        return ResponseEntity.ok(projectService.getDirectCallers(projectId, fileId, declarationId, getCurrentUserId()));
    }

    public record FileComparisonRequest(@NotEmpty @Size(max = 200) List<@NotNull UUID> fileIds) {}

    @PostMapping("/{projectId}/files/comparisons")
    public ResponseEntity<FileComparisonResponse> compareFiles(
            @PathVariable UUID projectId, @Valid @RequestBody FileComparisonRequest request) {
        return ResponseEntity.ok(projectService.compareFiles(projectId, getCurrentUserId(), request.fileIds()));
    }

    @PostMapping("/{projectId}/search")
    public ResponseEntity<List<Map<String, Object>>> searchCode(
            @PathVariable UUID projectId,
            @Valid @RequestBody SearchRequest request) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.searchCode(projectId, request.getQuery(), userId));
    }

    @GetMapping("/{projectId}/files/by-path")
    public ResponseEntity<Map<String, String>> getFileContentByPath(
            @PathVariable UUID projectId,
            @RequestParam String path) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(projectService.getFileContentByPath(projectId, path, userId));
    }

    // ---- Indexing job status and cancellation --------------------------------

    @GetMapping("/{projectId}/jobs/{jobId}")
    public ResponseEntity<IndexingJobResponse> getJobStatus(
            @PathVariable UUID projectId,
            @PathVariable UUID jobId) {
        UUID userId = getCurrentUserId();
        return ResponseEntity.ok(indexingJobService.getJobStatus(projectId, jobId, userId));
    }

    @PostMapping("/{projectId}/jobs/{jobId}/cancel")
    public ResponseEntity<Void> cancelJob(
            @PathVariable UUID projectId,
            @PathVariable UUID jobId) {
        UUID userId = getCurrentUserId();
        indexingJobService.cancelJob(projectId, jobId, userId);
        return ResponseEntity.ok().build();
    }

    private UUID getCurrentUserId(Authentication authentication) {
        return UUID.fromString(authentication.getName());
    }

    private UUID getCurrentUserId() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        return UUID.fromString(authentication.getName());
    }
}
