package com.codebaseai.backend.service;

import java.io.IOException;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;

import org.springframework.stereotype.Service;

import com.codebaseai.backend.config.AppProperties;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class ZipExtractionService {

    private final AppProperties properties;
    
    private static final List<String> IGNORED_DIRECTORIES = List.of(
        "node_modules",
        ".git",
        ".idea",
        ".vscode",
        "target",
        "build",
        "dist",
        "__pycache__"
    );
    
    private static final List<String> IGNORED_EXTENSIONS = List.of(
        ".jpg", ".jpeg", ".png", ".gif", ".ico", ".svg",
        ".pdf", ".doc", ".docx", ".xls", ".xlsx",
        ".zip", ".tar", ".gz", ".rar",
        ".exe", ".dll", ".so", ".dylib",
        ".class", ".jar", ".war",
        ".mp3", ".mp4", ".avi", ".mov",
        ".woff", ".woff2", ".ttf", ".eot"
    );

    // Secret-bearing files are matched by base name. Their contents would otherwise be
    // stored, embedded and sent to the model provider as chat or agent context.
    private static final List<String> IGNORED_SECRET_FILE_NAMES = List.of(
        ".env", ".netrc", ".npmrc", ".pypirc", ".git-credentials",
        "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519",
        "credentials", "credentials.json",
        "secrets.json", "secrets.yml", "secrets.yaml"
    );

    private static final List<String> IGNORED_SECRET_FILE_PREFIXES = List.of(".env.");

    private static final List<String> IGNORED_SECRET_EXTENSIONS = List.of(
        ".pem", ".key", ".p12", ".pfx", ".jks", ".keystore",
        ".tfvars", ".tfstate", ".tfstate.backup"
    );
    
    private static final long MAX_FILE_SIZE = 1_000_000; // 1MB per file
    private static final int MAX_TOTAL_FILES = 5000;
    
    public List<ExtractedFile> extractZip(Path zipPath, Path destinationDir) throws IOException {
        return extractZip(zipPath, destinationDir, false);
    }

    List<ExtractedFile> extractZip(Path zipPath, Path destinationDir, boolean stripRepositoryRoot) throws IOException {
        List<ExtractedFile> extractedFiles = new ArrayList<>();
        int fileCount = 0;
        long totalBytes = 0;
        long maxTotalBytes = properties.getUpload().getMaxTotalBytes();
        
        Path destination = destinationDir.toAbsolutePath().normalize();
        try (ZipFile archive = new ZipFile(zipPath.toFile())) {
            if (archive.size() == 0) {
                throw new ZipException("Uploaded ZIP contains no files");
            }
            var entries = archive.entries();
            
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (entry.isDirectory()) {
                    continue;
                }
                if (++fileCount > MAX_TOTAL_FILES) {
                    throw new ZipLimitExceededException(
                            "The archive contains more than " + MAX_TOTAL_FILES + " files");
                }
                
                String fileName = entry.getName().replace('\\', '/');
                if (fileName.startsWith("/") || fileName.contains(":")
                        || List.of(fileName.split("/")).contains("..")) {
                    continue;
                }
                if (stripRepositoryRoot) {
                    fileName = fileName.substring(fileName.indexOf('/') + 1);
                }

                Path targetPath;
                try {
                    targetPath = destination.resolve(fileName).normalize();
                } catch (InvalidPathException ex) {
                    throw new ZipException("ZIP contains an invalid file path");
                }
                if (!targetPath.startsWith(destination) || targetPath.equals(destination)) {
                    continue;
                }
                fileName = destination.relativize(targetPath).toString().replace('\\', '/');
                if (shouldIgnore(fileName)) {
                    // ZipFile can skip this entry without inflating its contents.
                    continue;
                }
                
                if (entry.getSize() > MAX_FILE_SIZE) {
                    throw new ZipLimitExceededException(
                        "File exceeds the per-file limit of " + MAX_FILE_SIZE + " bytes: " + fileName);
                }

                byte[] content;
                try (var input = archive.getInputStream(entry)) {
                    content = input.readNBytes((int) MAX_FILE_SIZE + 1);
                }
                if (content.length > MAX_FILE_SIZE) {
                    throw new ZipLimitExceededException(
                        "File exceeds the per-file limit of " + MAX_FILE_SIZE + " bytes: " + fileName);
                }
                CRC32 checksum = new CRC32();
                checksum.update(content);
                if (content.length != entry.getSize() || checksum.getValue() != entry.getCrc()) {
                    throw new ZipException("Invalid ZIP entry size or checksum");
                }
                totalBytes += content.length;

                // Per-file limits do not bound the archive as a whole: a small
                // ZIP can still expand to gigabytes over thousands of entries.
                if (totalBytes > maxTotalBytes) {
                    throw new ZipLimitExceededException(
                            "The archive expands to more than "
                                    + (maxTotalBytes / (1024 * 1024))
                                    + " MB, which exceeds the configured limit");
                }

                Files.createDirectories(targetPath.getParent());
                try {
                    Files.write(targetPath, content, StandardOpenOption.CREATE_NEW);
                } catch (FileAlreadyExistsException ex) {
                    throw new ZipException("ZIP contains conflicting file paths");
                }
                extractedFiles.add(new ExtractedFile(fileName, targetPath, content.length));
            }
        }
        
        return extractedFiles;
    }
    
    private boolean shouldIgnore(String fileName) {
        // Check directories
        for (String dir : IGNORED_DIRECTORIES) {
            if (fileName.contains("/" + dir + "/") || fileName.startsWith(dir + "/")) {
                return true;
            }
        }
        
        // Check extensions
        String lowercase = fileName.toLowerCase(Locale.ROOT);
        for (String ext : IGNORED_EXTENSIONS) {
            if (lowercase.endsWith(ext)) {
                return true;
            }
        }
        
        return isSecretFile(fileName);
    }

    private boolean isSecretFile(String fileName) {
        // ZIP entries use '/', but archives written on Windows may use '\'.
        String baseName = fileName.substring(
                Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\')) + 1)
            .toLowerCase(Locale.ROOT);
        if (IGNORED_SECRET_FILE_NAMES.contains(baseName)) {
            return true;
        }
        for (String prefix : IGNORED_SECRET_FILE_PREFIXES) {
            if (baseName.startsWith(prefix)) {
                return true;
            }
        }
        for (String ext : IGNORED_SECRET_EXTENSIONS) {
            if (baseName.endsWith(ext)) {
                return true;
            }
        }
        return false;
    }
    
    // Inner class to hold extracted file info
    public static class ExtractedFile {
        private final String path;
        private final Path filePath;
        private final long size;
        
        public ExtractedFile(String path, Path filePath, long size) {
            this.path = path;
            this.filePath = filePath;
            this.size = size;
        }
        
        public String getPath() { return path; }
        public Path getFilePath() { return filePath; }
        public long getSize() { return size; }
    }
}
