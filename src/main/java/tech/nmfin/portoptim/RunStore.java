package tech.nmfin.portoptim;

import java.io.IOException;
import java.nio.file.*;

final class RunStore {
    private final String bucket = System.getenv("RUN_BUCKET");
    private final Path directory = Path.of(System.getenv().getOrDefault("RUN_DIR", "runs"));
    private final CloudObjects objects = bucket == null ? null : new CloudObjects(bucket);

    void write(String id, String report) throws IOException, InterruptedException {
        if (objects != null) {
            if (!objects.create(id + ".json", report)) {
                throw new IOException("Report already exists: " + id);
            }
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
        if (objects != null) return objects.read(id + ".json");
        try {
            return Files.readString(directory.resolve(id + ".json"));
        } catch (NoSuchFileException ex) {
            return null;
        }
    }
}
