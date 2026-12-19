package com.codebaseai.backend.service;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import com.codebaseai.backend.dto.ProjectResponse;
import com.codebaseai.backend.dto.ProjectSettingsRequest;
import com.codebaseai.backend.dto.ProjectSettingsResponse;
import com.codebaseai.backend.dto.UploadTourResponse;
import com.codebaseai.backend.dto.DirectCallersResponse;
import com.codebaseai.backend.dto.FileComparisonResponse;
import com.codebaseai.backend.dto.FileComparisonResponse.FileComparison;
import com.codebaseai.backend.dto.FileComparisonResponse.Status;
import com.codebaseai.backend.dto.FileSymbolResponse;
import com.codebaseai.backend.model.ChatAttachment;
import com.codebaseai.backend.model.CodeChunk;
import com.codebaseai.backend.model.Project;
import com.codebaseai.backend.model.ProjectFile;
import com.codebaseai.backend.model.IndexingJob;
import com.codebaseai.backend.repository.CodeChunkRepository;
import com.codebaseai.backend.repository.CodeSymbolRepository;
import com.codebaseai.backend.repository.ProjectFileRepository;
import com.codebaseai.backend.repository.ProjectRepository;
import com.codebaseai.backend.config.AppProperties;
import com.codebaseai.backend.service.chunking.ParsedFile;
import com.codebaseai.backend.service.chunking.SourceLines;
import com.codebaseai.backend.storage.StoragePaths;
import com.codebaseai.backend.storage.StorageService;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

@Slf4j
@Service
@RequiredArgsConstructor
public class ProjectService {

    private static final String TOUR_SOURCE_ROOT = "backend/src/main/java/com/codebaseai/backend/";
    private static final List<UploadTourAnchor> UPLOAD_TOUR = List.of(
            new UploadTourAnchor("controller", "ProjectController", "uploadZip"),
            new UploadTourAnchor("service", "IndexingWorker", "processJob"),
            new UploadTourAnchor("service", "IndexingJobStateService", "publish"));

    private record UploadTourAnchor(String folder, String className, String method) {
        String path() {
            return TOUR_SOURCE_ROOT + folder + "/" + className + ".java";
        }
    }

    private final ProjectRepository projectRepository;
    private final ProjectFileRepository projectFileRepository;
    private final CodeChunkRepository codeChunkRepository;
    private final CodeSymbolRepository codeSymbolRepository;
    private final AiServiceClient aiServiceClient;
    private final StorageService storageService;
    private final AppProperties properties;
    private final IndexingJobService indexingJobService;
    private final IndexingGenerationCleanup generationCleanup;
    private final GitHubArchiveService gitHubArchives;

    @Transactional
    public ProjectResponse createProject(UUID userId, String name) {
        String trimmedName = name == null ? "" : name.trim();
        if (trimmedName.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Project name is required");
        }

        Project project = new Project();
        project.setUserId(userId);
        project.setName(trimmedName);
        project.setStatus("pending");

        projectRepository.save(project);

        // No indexing job exists yet; the upload step creates it.
        return mapToResponse(project, null);
    }

    public List<ProjectResponse> getUserProjects(UUID userId) {
        List<Project> projects = projectRepository.findByUserIdOrderByCreatedAtDesc(userId);
        // One extra query for the whole page: latest job per project (no N+1).
        Map<UUID, IndexingJob> latestJobs = indexingJobService.latestJobsFor(
                projects.stream().map(Project::getId).collect(Collectors.toList()));
        return projects.stream()
                .map(project -> mapToResponse(project, latestJobs.get(project.getId())))
                .collect(Collectors.toList());
    }

    public ProjectResponse getProject(UUID projectId, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        IndexingJob latestJob = indexingJobService.latestJobsFor(List.of(projectId)).get(projectId);
        return mapToResponse(project, latestJob);
    }

    public ProjectSettingsResponse getSettings(UUID projectId, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));
        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }
        return new ProjectSettingsResponse(project.getChatInstructions());
    }

    @Transactional
    public ProjectSettingsResponse updateSettings(UUID projectId, UUID userId, ProjectSettingsRequest request) {
        Project project = projectRepository.findByIdForUpdate(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));
        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        int maxChars = properties.getChat().getChatInstructionsMaxChars();
        String instructions = request.getChatInstructions() == null ? null : request.getChatInstructions().trim();
        if (instructions != null && !instructions.isEmpty()) {
            if (instructions.length() > maxChars) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Chat instructions must be at most " + maxChars + " characters");
            }
        } else {
            instructions = null;
        }

        project.setChatInstructions(instructions);
        projectRepository.save(project);
        return new ProjectSettingsResponse(instructions);
    }

    @Transactional
    public void deleteProject(UUID projectId, UUID userId) {
        Project project = projectRepository.findByIdForUpdate(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        List<UUID> uploads = indexingJobService.uploadsForProject(projectId);
        generationCleanup.queuePublishedGenerationsForDeletion(projectId);
        projectRepository.delete(project);
        org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                new org.springframework.transaction.support.TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        for (UUID uploadId : uploads) {
                            try {
                                storageService.deleteJobUpload(projectId, uploadId);
                            } catch (Exception e) {
                                log.warn("Failed to delete project upload {}", uploadId, e);
                            }
                        }
                        try {
                            storageService.deleteProject(projectId);
                        } catch (Exception e) {
                            log.warn("Failed to delete storage for project {}", projectId, e);
                        }
                        try {
                            storageService.deleteProjectGenerations(projectId);
                        } catch (Exception e) {
                            log.warn("Failed to delete generations for project {}", projectId, e);
                        }
                    }
                });
    }

    /**
     * Creates an indexing job for a project upload. Extraction and embedding
     * processing is performed asynchronously by a worker.
     * 
     * @param projectId Project to index
     * @param userId    User making the request (for ownership check)
     * @param file      Uploaded ZIP file
     * @return IndexingJob for the upload (status will be queued)
     * @throws IOException if file processing fails
     */
    public IndexingJob uploadZip(UUID projectId, UUID userId, 
            org.springframework.web.multipart.MultipartFile file) throws IOException {
        // Delegate to IndexingJobService for job creation with idempotency
        return indexingJobService.createOrGetJob(projectId, userId, file);
    }

    public IndexingJob importGitHub(UUID projectId, UUID userId, String url) throws IOException {
        requireOwnedProject(projectId, userId);
        try (var archive = gitHubArchives.download(url)) {
            return indexingJobService.enqueueGitHubArchive(projectId, userId, archive);
        }
    }

    public List<Map<String, Object>> getProjectFiles(UUID projectId, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        List<ProjectFile> files = projectFileRepository.findByProjectIdAndGenerationId(
                projectId, project.getActiveGenerationId());

        // Build tree structure
        Map<String, Object> root = new HashMap<>();
        root.put("name", "root");
        root.put("type", "directory");
        root.put("children", new ArrayList<>());

        for (ProjectFile file : files) {
            String[] parts = file.getPath().split("/");
            Map<String, Object> current = root;

            for (int i = 0; i < parts.length; i++) {
                String part = parts[i];
                boolean isFile = (i == parts.length - 1);

                List<Map<String, Object>> children = (List<Map<String, Object>>) current.get("children");
                Map<String, Object> existing = children.stream()
                        .filter(c -> c.get("name").equals(part))
                        .findFirst()
                        .orElse(null);

                if (existing == null) {
                    existing = new HashMap<>();
                    existing.put("name", part);
                    existing.put("type", isFile ? "file" : "directory");
                    existing.put("path", String.join("/", Arrays.copyOfRange(parts, 0, i + 1)));
                    if (isFile) {
                        existing.put("fileId", file.getId().toString());
                        existing.put("size", file.getSizeBytes());
                    } else {
                        existing.put("children", new ArrayList<>());
                    }
                    children.add(existing);
                }

                current = existing;
            }
        }

        return (List<Map<String, Object>>) root.get("children");
    }

    public ProjectFlows.Graph getFlows(UUID projectId, UUID userId) {
        UUID generation = getOwnedProject(projectId, userId).getActiveGenerationId();
        if (generation == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Wait for the first index to finish, then retry.");
        }
        return ProjectFlows.build(projectFileRepository.findByProjectIdAndGenerationId(projectId, generation),
                this::readFile);
    }

    public UploadTourResponse getUploadTour(UUID projectId, UUID userId) {
        Project project = getOwnedProject(projectId, userId);
        UUID generationId = project.getActiveGenerationId();
        if (generationId == null || !projectRepository.isGenerationPublished(projectId, generationId)) {
            throw uploadTourUnavailable();
        }

        List<UploadTourResponse.Stop> stops = new ArrayList<>();
        for (UploadTourAnchor anchor : UPLOAD_TOUR) {
            var files = projectFileRepository.findTop2ByProjectIdAndGenerationIdAndPath(projectId, generationId, anchor.path());
            if (files.size() != 1) throw uploadTourUnavailable();
            ProjectFile file = files.get(0);
            var declarations = codeSymbolRepository.findTop2ByProjectIdAndFileIdAndKindAndParentSymbolAndName(
                    projectId, file.getId(), ParsedFile.BLOCK_METHOD, anchor.className(), anchor.method());
            if (declarations.size() != 1) throw uploadTourUnavailable();
            var declaration = declarations.get(0);
            stops.add(new UploadTourResponse.Stop(file.getId(), file.getPath(), declaration.getStartLine(), declaration.getEndLine()));
        }
        return new UploadTourResponse(generationId, stops);
    }

    private ResponseStatusException uploadTourUnavailable() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Upload workflow tour is unavailable for this snapshot");
    }

    private Project getOwnedProject(UUID projectId, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }
        return project;
    }

    public GitHubPublisher.Source publishingSource(UUID projectId, UUID fileId, UUID userId) {
        Project project = getOwnedProject(projectId, userId);
        ProjectFile file = projectFileRepository.findById(fileId)
                .filter(f -> projectId.equals(f.getProjectId()) && f.getGenerationId() != null
                        && f.getGenerationId().equals(project.getActiveGenerationId()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Open a file from the current index."));
        if (project.getGithubRepository() == null || project.getPublishedCommitSha() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Import the project from GitHub first.");
        }
        return new GitHubPublisher.Source(project.getGithubRepository(), project.getPublishedCommitSha(),
                file.getPath(), readFile(file));
    }

    public Map<String, String> getFileContent(UUID projectId, UUID fileId, UUID userId) {
        getOwnedProject(projectId, userId);

        ProjectFile file = projectFileRepository.findById(fileId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found"));

        // The file must belong to the project named in the path, otherwise a
        // caller could pair an owned project id with someone else's file id.
        if (!file.getProjectId().equals(projectId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found in this project");
        }
        if (file.getGenerationId() != null
                && !projectRepository.isGenerationPublished(projectId, file.getGenerationId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found in this project");
        }

        return Map.of(
                "path", file.getPath(),
                "content", readFile(file),
                "size", String.valueOf(file.getSizeBytes())
        );
    }

    public List<FileSymbolResponse> getFileSymbols(UUID projectId, UUID fileId, UUID userId) {
        requirePublishedFile(projectId, fileId, userId);
        return codeSymbolRepository.findByProjectIdAndFileIdOrderByStartLineAscIdAsc(projectId, fileId)
                .stream().map(FileSymbolResponse::from).toList();
    }

    public DirectCallersResponse getDirectCallers(UUID projectId, UUID fileId, UUID declarationId, UUID userId) {
        requirePublishedFile(projectId, fileId, userId);
        if (!codeSymbolRepository.existsByIdAndProjectIdAndFileId(declarationId, projectId, fileId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Published declaration not found in this file");
        }
        return aiServiceClient.directCallers(projectId, fileId, declarationId);
    }

    private void requirePublishedFile(UUID projectId, UUID fileId, UUID userId) {
        requireOwnedProject(projectId, userId);
        if (projectFileRepository.findPublishedFiles(projectId, List.of(fileId)).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Published file not found in this project");
        }
    }

    private String readFile(ProjectFile file) {
        try {
            return storageService.readGenerationText(file.getProjectId(), file.getGenerationId(), file.getPath());
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to read file", e);
        }
    }

    record ChatSource(UUID generationId, Map<String, Object> context) {}

    ChatSource readChatSource(Project project, ChatAttachment attachment, int questionLength) {
        Integer start = attachment.startLine();
        Integer end = attachment.endLine();
        if (attachment.fileId() == null || start == null || end == null || start < 1 || end < start) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a valid file and line range");
        }
        int maxChars = Math.min(properties.getRetrieval().getChatContextMaxChars(),
                properties.getChat().getChatContextBudgetChars() - questionLength);
        if (end - start > maxChars) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected lines are too long for Chat");
        }
        ProjectFile file = projectFileRepository.findPublishedFiles(project.getId(), List.of(attachment.fileId()))
                .stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Published file not found in this project"));
        List<String> lines = SourceLines.split(readFile(file));
        if (end > lines.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected lines are outside the file");
        }
        List<String> selected = lines.subList(start - 1, end);
        long length = (long) end - start + selected.stream().mapToLong(String::length).sum();
        if (length > maxChars) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Selected lines are too long for Chat");
        }
        return new ChatSource(file.getGenerationId(), Map.of("file_id", file.getId(), "file_path", file.getPath(),
                "start_line", start, "end_line", end, "content", String.join("\n", selected), "selected", true));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public FileComparisonResponse compareFiles(UUID projectId, UUID userId, List<UUID> fileIds) {
        UUID activeGenerationId = getOwnedProject(projectId, userId).getActiveGenerationId();
        UUID currentGenerationId = activeGenerationId != null
                && projectRepository.isGenerationPublished(projectId, activeGenerationId) ? activeGenerationId : null;

        Map<UUID, ProjectFile> originals = new HashMap<>();
        for (ProjectFile file : projectFileRepository.findPublishedFiles(projectId, fileIds)) {
            originals.put(file.getId(), file);
        }
        var paths = originals.values().stream().map(ProjectFile::getPath).collect(Collectors.toSet());
        Map<String, List<ProjectFile>> currentFiles = currentGenerationId == null || paths.isEmpty() ? Map.of()
                : projectFileRepository.findByProjectIdAndGenerationIdAndPathIn(projectId, currentGenerationId, paths)
                        .stream().collect(Collectors.groupingBy(ProjectFile::getPath));

        List<FileComparison> comparisons = new ArrayList<>();
        for (UUID fileId : fileIds) {
            ProjectFile original = originals.get(fileId);
            if (original == null) {
                comparisons.add(new FileComparison(fileId, Status.VERSION_UNAVAILABLE, null, null, null, null));
                continue;
            }
            List<ProjectFile> matches = currentFiles.getOrDefault(original.getPath(), List.of());
            ProjectFile current = matches.size() == 1 ? matches.get(0) : null;
            Status status;
            if (currentGenerationId == null || matches.size() > 1) {
                status = Status.VERSION_UNAVAILABLE;
            } else if (current == null) {
                status = Status.REMOVED;
            } else {
                status = original.getContentHash().equals(current.getContentHash()) ? Status.UNCHANGED : Status.CHANGED;
            }
            comparisons.add(new FileComparison(fileId, status, original.getPath(), original.getGenerationId(),
                    original.getId(), current == null ? null : current.getId()));
        }
        return new FileComparisonResponse(currentGenerationId, comparisons);
    }

    public List<Map<String, Object>> searchCode(UUID projectId, String query, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        // Generate embedding for query
        List<List<Double>> queryEmbeddings = aiServiceClient.generateEmbeddings(List.of(query));
        List<Double> queryEmbedding = queryEmbeddings.get(0);

        // Convert to pgvector format
        String embeddingString = Arrays.toString(queryEmbedding.toArray());

        // Search similar chunks
        List<CodeChunk> similarChunks = codeChunkRepository.findSimilarChunks(
                projectId,
                project.getActiveGenerationId(),
                embeddingString,
                properties.getRetrieval().getSearchTopK()
        );

        // Build results with file info
        List<Map<String, Object>> results = new ArrayList<>();
        for (CodeChunk chunk : similarChunks) {
            ProjectFile file = projectFileRepository.findById(chunk.getFileId()).orElse(null);
            if (file != null) {
                Map<String, Object> result = new HashMap<>();
                result.put("chunkId", chunk.getId().toString());
                result.put("fileId", file.getId().toString());
                result.put("filePath", file.getPath());
                result.put("startLine", chunk.getStartLine());
                result.put("endLine", chunk.getEndLine());
                result.put("content", chunk.getContent().substring(0, Math.min(200, chunk.getContent().length())));
                result.put("symbol", chunk.getSymbol());
                result.put("chunkType", chunk.getChunkType());
                result.put("tokens", chunk.getTokenCount());
                result.put("similarity", calculateSimilarity(queryEmbedding, chunk.getEmbedding()));
                results.add(result);
            }
        }

        return results;
    }

    private double calculateSimilarity(List<Double> queryEmbedding, float[] chunkEmbedding) {
        // Cosine similarity
        double dotProduct = 0;
        double queryNorm = 0;
        double chunkNorm = 0;

        for (int i = 0; i < queryEmbedding.size(); i++) {
            dotProduct += queryEmbedding.get(i) * chunkEmbedding[i];
            queryNorm += queryEmbedding.get(i) * queryEmbedding.get(i);
            chunkNorm += chunkEmbedding[i] * chunkEmbedding[i];
        }

        return dotProduct / (Math.sqrt(queryNorm) * Math.sqrt(chunkNorm));
    }

    public Map<String, String> getFileContentByPath(UUID projectId, String path, UUID userId) {
        Project project = projectRepository.findById(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));

        if (!project.getUserId().equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }

        // The storage backend owns the traversal guard, but surface a 400 here
        // (rather than a 500) so a malformed path reads as a client error.
        try {
            StoragePaths.requireRelative(path);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid path");
        }

        if (!storageService.generationFileExists(projectId, project.getActiveGenerationId(), path)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found: " + path);
        }

        try {
            return Map.of(
                    "path", path,
                    "content", storageService.readGenerationText(projectId, project.getActiveGenerationId(), path)
            );
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to read file", e);
        }
    }

    private void requireOwnedProject(UUID projectId, UUID userId) {
        UUID owner = projectRepository.findOwnerId(projectId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Project not found"));
        if (!owner.equals(userId)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Access denied");
        }
    }

    private ProjectResponse mapToResponse(Project project, IndexingJob latestJob) {
        return new ProjectResponse(
                project.getId(),
                project.getName(),
                project.getStatus(),
                project.getFileCount(),
                project.getTotalSizeBytes(),
                project.getErrorMessage(),
                project.getCreatedAt(),
                latestJob != null ? latestJob.getId() : null,
                latestJob != null ? latestJob.getProgressPercent() : null,
                latestJob != null ? latestJob.getStatus() : null,
                project.getPublishedCommitSha(),
                project.getGithubRepository()
        );
    }

}
