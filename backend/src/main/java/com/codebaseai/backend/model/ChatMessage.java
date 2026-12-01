package com.codebaseai.backend.model;

import java.time.LocalDateTime;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import lombok.Data;

@Entity
@Table(name = "chat_messages")
@Data
public class ChatMessage {
    
    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;
    
    @Column(name = "session_id")
    private UUID sessionId; // nullable: legacy session-based chats only
    
    @Column(nullable = false)
    private String role; // "user" or "assistant"
    
    @Column(nullable = false, columnDefinition = "TEXT")
    private String content;
    
    @Column(columnDefinition = "TEXT")
    private String citations;

    @Column(name = "conversation_id")
    private UUID conversationId; // the conversation this message belongs to

    @Column(name = "reply_to_message_id")
    private UUID replyToMessageId;

    @Column(name = "run_metadata", columnDefinition = "TEXT")
    private String runMetadata;

    @Embedded
    private ChatAttachment attachment;
    
    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;
    
    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
    }
}
