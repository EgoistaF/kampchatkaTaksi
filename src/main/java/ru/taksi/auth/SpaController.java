package ru.taksi.auth;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * Ссылка «поделиться поездкой» /trip/&lt;секрет&gt; открывает тот же index.html, что и корень: маршрут разбирает
 * React (App.tsx). Корень «/» отдаёт сам Spring Boot (welcome page). Шаблон секрета совпадает с App.tsx —
 * иначе любой путь /trip/… был бы открыт без входа.
 */
@Controller
class SpaController {

    /** Для SecurityConfig: полный путь без query string (RegexRequestMatcher сверяет и её). */
    static final String TRIP_PATH = "^/trip/[A-Za-z0-9_-]{40,64}$";

    @GetMapping("/trip/{token:[A-Za-z0-9_-]{40,64}}")
    String sharedTrip() {
        return "forward:/index.html";
    }
}
