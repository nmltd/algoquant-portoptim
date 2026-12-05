package tech.nmfin.portoptim;

import com.google.gson.JsonParser;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;

final class CloudObjects {
    private final String bucket;
    private String token;
    private Instant tokenExpires = Instant.EPOCH;

    CloudObjects(String bucket) {
        this.bucket = bucket;
    }

    String read(String name) throws IOException, InterruptedException {
        var request = authorized("https://storage.googleapis.com/storage/v1/b/" + bucket
                + "/o/" + encode(name) + "?alt=media").GET().build();
        var response = MarketData.HTTP.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() == 404) return null;
        requireSuccess(response);
        return response.body();
    }

    boolean create(String name, String value) throws IOException, InterruptedException {
        var request = authorized("https://storage.googleapis.com/upload/storage/v1/b/" + bucket
                + "/o?uploadType=media&ifGenerationMatch=0&name=" + encode(name))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(value)).build();
        var response = MarketData.HTTP.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() == 412) return false;
        requireSuccess(response);
        return true;
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private static void requireSuccess(HttpResponse<String> response) throws IOException {
        if (response.statusCode() / 100 != 2) {
            throw new IOException("Cloud Storage returned " + response.statusCode());
        }
    }

    private HttpRequest.Builder authorized(String url) throws IOException, InterruptedException {
        return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(12))
                .header("Authorization", "Bearer " + accessToken());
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
