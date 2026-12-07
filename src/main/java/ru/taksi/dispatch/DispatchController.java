package ru.taksi.dispatch;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.taksi.api.ApiErrors;
import ru.taksi.dispatch.DispatchService.DispatchReport;

@RestController
@RequestMapping("/api/v1/dispatch")
@Tag(name = "Диспетчер", description = "Шаг 4: буферный подбор водителей венгерским алгоритмом (слайд 8)")
@SecurityRequirement(name = ApiErrors.BEARER)
public class DispatchController {

    private final DispatchService dispatch;

    public DispatchController(DispatchService dispatch) {
        this.dispatch = dispatch;
    }

    @PostMapping("/run")
    @Operation(summary = "Запустить раунд подбора сейчас",
            description = "Для демонстрации: обычно раунды идут сами каждые taksi.dispatch.interval. "
                    + "Отчёт показывает сумму подач по венгерскому алгоритму и для сравнения — жадного выбора. "
                    + "Служебный метод: только роль ADMIN.")
    @ApiResponse(responseCode = "200", description = "Отчёт раунда")
    @ApiErrors.Unauthorized
    @ApiErrors.Forbidden
    public DispatchReport run() {
        return dispatch.runRound();
    }
}
