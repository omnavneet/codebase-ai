package com.codebaseai.backend.model;

import java.time.LocalDateTime;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import lombok.Data;

@Entity
@Table(name = "projects")
@Data
public class Project {
    
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;
    
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    
    @Column(nullable = false)
    private String name;
    
    @Column(nullable = false)
    private String status; // pending, processing, ready, error
    
    @Column(name = "file_count")
    private Integer fileCount = 0;
    
    @Column(name = "total_size_bytes")
    private Long totalSizeBytes = 0L;
    
    @Column(name = "error_message")
    private String errorMessage;

    @Column(name = "chat_instructions", columnDefinition = "TEXT")
    private String chatInstructions;

    @Column(name = "active_generation_id")
    private UUID activeGenerationId;

    @Column(name = "published_commit_sha", length = 40)
    private String publishedCommitSha;
    @Column(name = "github_repository", length = 140)
    private String githubRepository;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
    
    @Column(name = "updated_at")
    private LocalDateTime updatedAt;
    
    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = LocalDateTime.now();
    }
    
    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
