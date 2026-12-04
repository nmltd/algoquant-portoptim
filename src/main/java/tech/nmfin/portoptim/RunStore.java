package tech.nmfin.portoptim;

import com.google.gson.JsonParser;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.*;

final class RunStore {
    private final String bucket = System.getenv("RUN_BUCKET");
    private final Path directory = Path.of(System.getenv().getOrDefault("RUN_DIR", "runs"));
    private String token;
    private Instant tokenExpires = Instant.EPOCH;

    void write(String id, String report) throws IOException, InterruptedException {
        if (bucket != null) {
            var request = authorized("https://storage.googleapis.com/upload/storage/v1/b/" + bucket
                    + "/o?uploadType=media&ifGenerationMatch=0&name=" + id + ".json")
                    .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(report));
            send(request);
            return;
        }
        Files.createDirectories(directory);
        var tmp = Files.createTempFile(directory, "report-", ".tmp");
        try {
            Files.writeString(tmp, report);
            Files.move(tmp, directory.resolve(id + ".json"), StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    String read(String id) throws IOException, InterruptedException {
        if (bucket != null) {
            return send(authorized("https://storage.googleapis.com/storage/v1/b/" + bucket
                    + "/o/" + id + ".json?alt=media").GET());
        }
        try {
            return Files.readString(directory.resolve(id + ".json"));
        } catch (NoSuchFileException ex) {
            return null;
        }
    }

    private HttpRequest.Builder authorized(String url) throws IOException, InterruptedException {
        return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(12))
                .header("Authorization", "Bearer " + accessToken());
    }

    private String send(HttpRequest.Builder request) throws IOException, InterruptedException {
        var response = MarketData.HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() == 404 && request.build().method().equals("GET")) return null;
        if (response.statusCode() / 100 != 2) throw new IOException("Cloud Storage returned " + response.statusCode());
        return response.body();
    }

    private synchronized String accessToken() throws IOException, InterruptedException {
        if (Instant.now().isBefore(tokenExpires)) return token;
        var request = HttpRequest.newBuilder(URI.create("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token"))
                .header("Metadata-Flavor", "Google").timeout(Duration.ofSeconds(5)).GET().build();
        var response = MarketData.HTTP.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) throw new IOException("Cloud identity unavailable.");
        var data = new JsonParser().parse(response.body()).getAsJsonObject();
        token = data.get("access_token").getAsString();
        tokenExpires = Instant.now().plusSeconds(Math.max(0, data.get("expires_in").getAsInt() - 60));
        return token;
    }
}
