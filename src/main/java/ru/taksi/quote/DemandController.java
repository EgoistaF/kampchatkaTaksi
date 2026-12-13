package ru.taksi.quote;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.DomainException;
import ru.taksi.geo.GeoPoint;
import ru.taksi.pricing.SurgeCalculator.SurgeResult;

/** «Ценовой будильник»: текущий коэффициент спроса в точке, без записи пина. */
@RestController
@Tag(name = "Спрос", description = "Текущий k для ценового будильника. Только чтение — опрос не влияет на цену.")
public class DemandController {

    private final QuoteService quotes;

    public DemandController(QuoteService quotes) {
        this.quotes = quotes;
    }

    @GetMapping("/api/v1/demand")
    @Operation(summary = "Текущий спрос в точке", description = "k = f(пины / свободные машины), как в цене (слайд 7), но без пина.")
    @ApiResponse(responseCode = "200", description = "pins, freeCars, ratio, k")
    @ApiResponse(responseCode = "422", description = "OUTSIDE_SERVICE_AREA")
    public SurgeResult demand(@RequestParam double lat, @RequestParam double lon) {
        if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_PARAMETER", "lat −90…90, lon −180…180");
        }
        return quotes.currentSurge(new GeoPoint(lat, lon));
    }
}
