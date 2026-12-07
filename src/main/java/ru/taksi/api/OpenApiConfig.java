package ru.taksi.api;

import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import org.springframework.context.annotation.Configuration;

/** Кнопка Authorize в Swagger UI: токен из POST /api/v1/auth/login подставляется в защищённые запросы. */
@Configuration
@SecurityScheme(name = ApiErrors.BEARER, type = SecuritySchemeType.HTTP, scheme = "bearer", bearerFormat = "JWT")
public class OpenApiConfig {
}
