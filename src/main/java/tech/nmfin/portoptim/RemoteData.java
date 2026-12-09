package tech.nmfin.portoptim;

import java.io.IOException;
import java.io.InputStream;
import java.net.*;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Downloads a price file from a link the user gives: a Google Sheet, a Google Drive or Dropbox file, or any
 * public https link to a CSV or Excel file.
 *
 * <p>The server fetches the link, so every hop is checked against private, loopback and link-local addresses,
 * including the Cloud Run metadata server. Redirects are followed by hand so that each target is checked too.
 * A host could still resolve differently between the check and the connection; the metadata server
 * additionally requires a header these requests never send.</p>
 */
final class RemoteData {
    record Download(String name, byte[] bytes) {}

    private static final int MAX_REDIRECTS = 5;
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(Duration.ofSeconds(6))
            .build();
    private static final Pattern SHEET = Pattern.compile("/spreadsheets/d/(e/)?([A-Za-z0-9_-]+)");
    private static final Pattern DRIVE_FILE = Pattern.compile("/file/d/([A-Za-z0-9_-]+)");
    private static final Pattern GID = Pattern.compile("(?:^|[#&?])gid=(\\d+)");

    private RemoteData() {}

    static Download fetch(String link) throws InterruptedException {
        URI uri = normalize(link);
        try {
            for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                checkPublic(uri);
                var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(20))
                        .header("User-Agent", "NMFinTech-PortOptim/1.0").header("Accept", "text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,*/*")
                        .GET().build();
                HttpResponse<InputStream> response = HTTP.send(request, HttpResponse.BodyHandlers.ofInputStream());
                try (InputStream body = response.body()) {
                    int status = response.statusCode();
                    if (status >= 300 && status < 400) {
                        String location = response.headers().firstValue("Location")
                                .orElseThrow(() -> new IllegalArgumentException("The link redirected without a destination."));
                        uri = redirect(uri, location);
                        continue;
                    }
                    if (status == 401 || status == 403 || status == 404)
                        throw new IllegalArgumentException("The link could not be opened (HTTP " + status
                                + "). Share the file so that anyone with the link can view it.");
                    if (status != 200)
                        throw new IllegalArgumentException("The link returned HTTP " + status + ". Check the link and try again.");
                    String type = response.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT);
                    if (type.startsWith("text/html"))
                        throw new IllegalArgumentException("The link opened a web page, not a file. For Google Sheets, share the sheet "
                                + "so that anyone with the link can view it; for other sites, use a direct link to the .csv or .xlsx file.");
                    byte[] bytes = body.readNBytes(PriceTable.MAX_BYTES + 1);
                    if (bytes.length > PriceTable.MAX_BYTES) throw new IllegalArgumentException("Files are limited to 5 MB.");
                    return new Download(fileName(uri, response.headers().firstValue("Content-Disposition").orElse("")), bytes);
                }
            }
            throw new IllegalArgumentException("The link redirected too many times.");
        } catch (HttpTimeoutException ex) {
            throw new IllegalArgumentException("The link took too long to respond. Try again or upload the file instead.");
        } catch (UnknownHostException ex) {
            throw new IllegalArgumentException("Could not find the website in the link. Check the address.");
        } catch (IOException ex) {
            throw new IllegalArgumentException("Could not download the link. Check the address or upload the file instead.");
        }
    }

    /** Validates the link and rewrites sharing links into direct downloads. */
    static URI normalize(String link) {
        String text = link == null ? "" : link.trim();
        if (text.isEmpty()) throw new IllegalArgumentException("Paste a link to a file.");
        if (text.length() > 2000) throw new IllegalArgumentException("The link is too long.");
        URI uri;
        try {
            uri = new URI(text);
        } catch (URISyntaxException ex) {
            throw new IllegalArgumentException("That does not look like a web address.");
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null)
            throw new IllegalArgumentException("Use a link that starts with https://.");
        if (uri.getRawUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443))
            throw new IllegalArgumentException("Links with a user name or a custom port are not supported.");
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        String path = uri.getRawPath() == null ? "" : uri.getRawPath();
        String extra = (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()) + (uri.getRawFragment() == null ? "" : "#" + uri.getRawFragment());

        if (host.equals("docs.google.com")) {
            Matcher sheet = SHEET.matcher(path);
            if (sheet.find()) {
                Matcher gid = GID.matcher(extra);
                String tab = gid.find() ? "&gid=" + gid.group(1) : "";
                return URI.create(sheet.group(1) != null
                        ? "https://docs.google.com/spreadsheets/d/e/" + sheet.group(2) + "/pub?output=csv" + tab
                        : "https://docs.google.com/spreadsheets/d/" + sheet.group(2) + "/export?format=csv" + tab);
            }
        }
        if (host.equals("drive.google.com")) {
            Matcher file = DRIVE_FILE.matcher(path);
            if (file.find()) return URI.create("https://drive.google.com/uc?export=download&id=" + file.group(1));
        }
        if (host.equals("dropbox.com") || host.equals("www.dropbox.com")) {
            String query = uri.getRawQuery() == null ? "" : uri.getRawQuery().replaceAll("(^|&)dl=0(&|$)", "$1").replaceAll("&$", "");
            return URI.create("https://www.dropbox.com" + path + "?" + (query.isEmpty() ? "" : query + "&") + "dl=1");
        }
        // Keep the path and query as they were encoded: decoding them would turn an encoded + or & in a signed
        // link into a different character and break the signature.
        return URI.create("https://" + uri.getRawAuthority().toLowerCase(Locale.ROOT) + path
                + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery()));
    }

    /** The target of a redirect. Some servers send spaces unencoded in Location; browsers accept those. */
    static URI redirect(URI from, String location) {
        try {
            return from.resolve(location.trim().replace(" ", "%20"));
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("The link redirected to an address that could not be read.");
        }
    }

    /**
     * Decodes %XX escapes as in a URL path, leaving + as it is, as RFC 5987 file names and encodeURIComponent
     * require. Text with a malformed escape is returned as it was.
     */
    static String percentDecode(String text) {
        try {
            return URLDecoder.decode(text.replace("+", "%2B"), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            return text;
        }
    }

    /** Rejects links to this machine, private networks and cloud metadata services. */
    static void checkPublic(URI uri) throws UnknownHostException {
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null
                || (uri.getPort() != -1 && uri.getPort() != 443))
            throw new IllegalArgumentException("The link redirected to an unsupported address.");
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if (host.equals("localhost") || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local"))
            throw new IllegalArgumentException("Links to private networks are not allowed.");
        for (InetAddress address : InetAddress.getAllByName(host)) {
            if (!isPublic(address)) throw new IllegalArgumentException("Links to private networks are not allowed.");
        }
    }

    static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] b = address.getAddress();
        if (address instanceof Inet6Address) {
            if ((b[0] & 0xFE) == 0xFC) return false; // fc00::/7 unique local
            boolean mapped = true; // ::ffff:a.b.c.d carries an IPv4 address
            for (int i = 0; i < 10; i++) mapped &= b[i] == 0;
            if (mapped && (b[10] & 0xFF) == 0xFF && (b[11] & 0xFF) == 0xFF) {
                try {
                    return isPublic(InetAddress.getByAddress(new byte[]{b[12], b[13], b[14], b[15]}));
                } catch (UnknownHostException ex) {
                    return false;
                }
            }
            return true;
        }
        int first = b[0] & 0xFF, second = b[1] & 0xFF;
        if (first == 0 || first >= 240) return false;                     // "this network", reserved, broadcast
        if (first == 100 && second >= 64 && second <= 127) return false;  // 100.64.0.0/10 carrier-grade NAT
        if (first == 192 && second == 0 && (b[2] & 0xFF) == 0) return false; // 192.0.0.0/24 protocol assignments
        if (first == 198 && (second == 18 || second == 19)) return false; // 198.18.0.0/15 benchmarking
        return true;
    }

    private static String fileName(URI uri, String disposition) {
        Matcher star = Pattern.compile("filename\\*=UTF-8''([^;]+)", Pattern.CASE_INSENSITIVE).matcher(disposition);
        if (star.find()) return percentDecode(star.group(1));
        Matcher plain = Pattern.compile("filename=\"?([^\";]+)\"?", Pattern.CASE_INSENSITIVE).matcher(disposition);
        if (plain.find()) return plain.group(1);
        String path = uri.getPath() == null ? "" : uri.getPath();
        String last = path.substring(path.lastIndexOf('/') + 1);
        return last.isEmpty() || last.equals("export") || last.equals("pub") || last.equals("uc") ? uri.getHost() : last;
    }
}
