package com.codebaseai.backend.storage;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.codebaseai.backend.config.AppProperties;
import com.codebaseai.backend.service.ZipExtractionService;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * Filesystem-backed {@link StorageService} used for local development and the
 * single-node Docker Compose deployment. Project data lives at
 * {@code <app.upload.directory>/<projectId>/}.
 *
 * <p>Selected unless {@code app.storage.provider=s3} is set.

 * <p>Extraction writes straight into the project directory, so
 * {@link #persistExtractedFiles} has nothing to commit - the S3 backend does.
 */
@Slf4j
@Service
@RequiredArgsConstructor
@ConditionalOnProperty(name = "app.storage.provider", havingValue = "local", matchIfMissing = true)
public class LocalStorageService implements StorageService {

    private final AppProperties properties;

    private Path projectDirectory(UUID projectId) {
        return Paths.get(properties.getUpload().getDirectory(), projectId.toString());
    }

    private Path resolve(UUID projectId, String relativePath) {
        return StoragePaths.resolveWithin(projectDirectory(projectId), relativePath);
    }

    private Path jobUploadPath(UUID projectId, UUID uploadId) {
        return Paths.get(properties.getUpload().getDirectory(), ".job-uploads",
                projectId.toString(), uploadId + ".zip");
    }

    private Path generationDirectory(UUID projectId, UUID generationId) {
        return Paths.get(properties.getUpload().getDirectory(), ".generations",
                projectId.toString(), generationId.toString());
    }

    @Override
    public Path generationExtractionDirectory(UUID projectId, UUID generationId) throws IOException {
        Path directory = generationDirectory(projectId, generationId);
        Files.createDirectories(directory);
        return directory;
    }

    @Override
    public void persistGeneration(UUID projectId, UUID generationId, Path extractionDirectory,
                                  List<ZipExtractionService.ExtractedFile> files) {
        // Files were extracted into their immutable generation directory.
    }

    @Override
    public void discardGenerationExtraction(Path extractionDirectory) {
        // The extraction directory is the generation and is cleaned separately.
    }

    @Override
    public boolean generationFileExists(UUID projectId, UUID generationId, String relativePath) {
        if (generationId == null) {
            return exists(projectId, relativePath);
        }
        try {
            return Files.isRegularFile(StoragePaths.resolveWithin(generationDirectory(projectId, generationId), relativePath));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @Override
    public String readGenerationText(UUID projectId, UUID generationId, String relativePath) throws IOException {
        if (generationId == null) {
            return readText(projectId, relativePath);
        }
        return Files.readString(StoragePaths.resolveWithin(generationDirectory(projectId, generationId), relativePath),
                StandardCharsets.UTF_8);
    }

    @Override
    public void deleteGeneration(UUID projectId, UUID generationId) throws IOException {
        deleteTree(generationDirectory(projectId, generationId));
    }

    @Override
    public void deleteProjectGenerations(UUID projectId) throws IOException {
        deleteTree(Paths.get(properties.getUpload().getDirectory(), ".generations", projectId.toString()));
    }

    private void deleteTree(Path directory) throws IOException {
        if (!Files.exists(directory)) {
            return;
        }
        try (Stream<Path> paths = Files.walk(directory)) {
            for (Path path : paths.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(path);
            }
        }
    }

    @Override
    public void storeJobArchive(Resource archive, UUID projectId, UUID uploadId) throws IOException {
        Path destination = jobUploadPath(projectId, uploadId);
        Files.createDirectories(destination.getParent());
        Path temporary = Files.createTempFile(destination.getParent(), "upload-", ".tmp");
        try {
            try (var input = archive.getInputStream()) {
                Files.copy(input, temporary, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            }
            Files.move(temporary, destination, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    @Override
    public Path materializeJobUpload(UUID projectId, UUID uploadId) throws IOException {
        Path path = jobUploadPath(projectId, uploadId);
        if (!Files.isRegularFile(path)) {
            throw new java.nio.file.NoSuchFileException(path.toString());
        }
        return path;
    }

    @Override
    public void releaseJobUpload(Path localCopy) {
        // The durable file itself is directly readable on local storage.
    }

    @Override
    public void deleteJobUpload(UUID projectId, UUID uploadId) throws IOException {
        Files.deleteIfExists(jobUploadPath(projectId, uploadId));
    }

    @Override
    public Path storeZip(MultipartFile file, UUID projectId) throws IOException {
        // Stage OUTSIDE the project directory, with the projectId in the name so
        // the worker can find it again. The worker wipes the project directory
        // (deleteProject) to replace a previous index BEFORE it reads the staged
        // ZIP back, so staging inside <upload-dir>/<projectId>/ would delete the
        // upload we are about to process. A temp file (like the S3 backend uses)
        // keeps the staged archive clear of that cleanup.
        Path staging = Files.createTempFile(
                "codebase-ai-upload-" + projectId + "-", ".zip");
        file.transferTo(staging.toAbsolutePath());
        return staging;
    }

    @Override
    public Path extractionDirectory(UUID projectId) throws IOException {
        Path projectDir = projectDirectory(projectId);
        Files.createDirectories(projectDir);
        return projectDir;
    }

    @Override
    public void persistExtractedFiles(UUID projectId, Path extractionDirectory,
            List<ZipExtractionService.ExtractedFile> files) {
        // Extraction already wrote the files into the project directory.
    }

    @Override
    public void discardStagingFile(Path stagingFile) {
        if (stagingFile == null) {
            return;
        }
        try {
            Files.deleteIfExists(stagingFile);
        } catch (IOException e) {
            log.warn("Failed to delete staged upload {}: {}", stagingFile, e.getMessage());
        }
    }

    @Override
    public boolean exists(UUID projectId, String relativePath) {
        try {
            return Files.isRegularFile(resolve(projectId, relativePath));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @Override
    public byte[] readBytes(UUID projectId, String relativePath) throws IOException {
        return Files.readAllBytes(resolve(projectId, relativePath));
    }

    @Override
    public String readText(UUID projectId, String relativePath) throws IOException {
        return Files.readString(resolve(projectId, relativePath), StandardCharsets.UTF_8);
    }

    @Override
    public void writeText(UUID projectId, String relativePath, String content) throws IOException {
        Path target = resolve(projectId, relativePath);
        Files.createDirectories(target.getParent());
        Files.writeString(target, content, StandardCharsets.UTF_8);
    }

    @Override
    public List<GeneratedFile> listGeneratedFiles(UUID projectId) throws IOException {
        Path directory = projectDirectory(projectId).resolve(GENERATED_DIRECTORY);
        if (!Files.isDirectory(directory)) {
            return List.of();
        }
        try (Stream<Path> files = Files.list(directory)) {
            return files.filter(Files::isRegularFile)
                    .map(path -> new GeneratedFile(path.getFileName().toString(), sizeOf(path)))
                    .sorted(Comparator.comparing(GeneratedFile::name))
                    .toList();
        }
    }

    @Override
    public void deleteProject(UUID projectId) throws IOException {
        Path projectDir = projectDirectory(projectId);
        if (!Files.exists(projectDir)) {
            return;
        }
        // try-with-resources: an unclosed walk stream keeps a directory handle
        // open, which on Windows prevents the directory from being deleted at all.
        try (Stream<Path> paths = Files.walk(projectDir)) {
            paths.sorted(Comparator.reverseOrder())
                    .forEach(path -> {
                        try {
                            Files.delete(path);
                        } catch (IOException e) {
                            log.warn("Failed to delete {}: {}", path, e.getMessage());
                        }
                    });
        }
    }

    private long sizeOf(Path path) {
        try {
            return Files.size(path);
        } catch (IOException e) {
            return 0L;
        }
    }
}
