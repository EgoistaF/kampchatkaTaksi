package ru.taksi.auth;

import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Component;
import ru.taksi.auth.AuthDtos.TokenResponse;
import ru.taksi.config.TaksiProperties;

import java.time.Instant;

/** Выпуск JWT. В токене только id учётки, роль и сроки — без телефона и имени. */
@Component
public class JwtTokens {

    private final JwtEncoder jwt;
    private final TaksiProperties.Auth props;

    public JwtTokens(JwtEncoder jwt, TaksiProperties properties) {
        this.jwt = jwt;
        this.props = properties.auth();
    }

    public TokenResponse issue(long accountId, Account.Role role, Instant now) {
        Instant expiresAt = now.plus(props.tokenTtl());
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(SecurityConfig.ISSUER)
                .subject(String.valueOf(accountId))
                .issuedAt(now)
                .expiresAt(expiresAt)
                .claim("role", role.name())
                .build();
        String token = jwt.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
        return new TokenResponse(token, "Bearer", expiresAt, role);
    }
}
