package com.codebaseai.backend.controller;

import java.security.Principal;
import java.util.UUID;

import org.springframework.web.bind.annotation.*;

import com.codebaseai.backend.service.GitHubPublisher;
import com.codebaseai.backend.service.ProjectService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import lombok.RequiredArgsConstructor;

@RestController
@RequiredArgsConstructor
public class GitHubDraftController {
    private final ProjectService projects;
    private final GitHubPublisher publisher;

    public record Edit(@NotNull UUID fileId, @NotBlank @Size(max = 140) String repository,
                       @NotBlank @Pattern(regexp = "[a-f0-9]{40}") String commit,
                       @NotBlank @Size(max = 120) @Pattern(regexp = "[^\\p{Cntrl}]+") String title,
                       @NotBlank @Size(max = 100000) String content,
                       @NotNull @AssertTrue Boolean approved) {}

    @PostMapping("/api/projects/{projectId}/github/drafts")
    public GitHubPublisher.Result publish(@PathVariable UUID projectId, Principal principal,
            @RequestHeader("X-GitHub-Token") String token, @Valid @RequestBody Edit edit) {
        var source = projects.publishingSource(projectId, edit.fileId(), UUID.fromString(principal.getName()));
        return publisher.publish(source, edit.repository(), edit.commit(), edit.title(), edit.content(), token);
    }
}
