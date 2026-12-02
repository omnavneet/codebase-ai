package com.codebaseai.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.net.InetSocketAddress;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.reactive.function.client.WebClientResponseException;

import com.codebaseai.backend.config.AppProperties;
import com.codebaseai.backend.config.GlobalExceptionHandler;
import com.sun.net.httpserver.HttpServer;

/**
 * Guards the Spring wiring of {@link AiServiceClient}.
 *
 * <p>This class once carried BOTH {@code @RequiredArgsConstructor} and an
 * explicit constructor, so Lombok generated a second (AppProperties, WebClient)
 * constructor alongside the explicit (AppProperties) one. Spring saw two
 * constructors, none {@code @Autowired}, and no default - so it failed to
 * instantiate the bean at startup with "No default constructor found". The
 * trivial {@code BackendApplicationTests} does not load the context, so that
 * class of bug is invisible there; these assertions catch it in unit form.
 */
class AiServiceClientTest {

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"19", "Fri, 04 Dec 2026 12:00:00 GMT"})
    void investigatePreservesRateLimitAcrossPublicErrorResponse(String retryAfter) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/agent/investigate", exchange -> {
            if (retryAfter != null) exchange.getResponseHeaders().set(HttpHeaders.RETRY_AFTER, retryAfter);
            exchange.sendResponseHeaders(429, -1);
            exchange.close();
        });
        server.start();
        try {
            var properties = new AppProperties();
            properties.getAiService().setUrl("http://127.0.0.1:" + server.getAddress().getPort());
            var client = new AiServiceClient(properties);
            var failure = assertThrows(WebClientResponseException.TooManyRequests.class,
                    () -> client.investigate("Where?", "project", null));
            var response = new GlobalExceptionHandler().handleAiServiceFailure(failure, new MockHttpServletRequest());
            assertEquals(429, response.getStatusCode().value());
            assertEquals(429, response.getBody().status());
            assertEquals(retryAfter, response.getHeaders().getFirst(HttpHeaders.RETRY_AFTER));
        } finally {
            server.stop(0);
        }
    }

    @Test
    void hasExactlyOneConstructorSoSpringCanAutowireIt() {
        assertEquals(1, AiServiceClient.class.getDeclaredConstructors().length,
                "AiServiceClient must expose exactly one constructor (Lombok must not "
                        + "generate a second one alongside the explicit constructor)");
    }

    @Test
    void springCanInstantiateTheBean() {
        try (AnnotationConfigApplicationContext context =
                     new AnnotationConfigApplicationContext()) {
            context.register(AppProperties.class, AiServiceClient.class);
            context.refresh();
            assertNotNull(context.getBean(AiServiceClient.class),
                    "Spring must be able to construct AiServiceClient (it once failed "
                            + "with 'No default constructor found')");
        }
    }
}
