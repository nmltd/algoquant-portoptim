package tech.nmfin.algoquant.data.historicaldata.coinbase;

import com.google.gson.JsonParser;
import java.io.IOException;
import java.net.URL;
import java.time.Clock;

public final class CoinbaseTestSource {
    private CoinbaseTestSource() {}

    @FunctionalInterface
    public interface Response {
        String fetch(URL url) throws IOException;
    }

    public static CoinbaseDailyCloseDownloader downloader(String directory, Clock clock, Response response) {
        return new CoinbaseDailyCloseDownloader(directory, clock,
                url -> JsonParser.parseString(response.fetch(url)));
    }
}
