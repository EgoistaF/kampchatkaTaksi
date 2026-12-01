package ru.taksi.demand;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

/** Пин спроса — метка точки А при запросе цены (слайд 7). */
@Entity
@Table(name = "demand_pin")
public class DemandPin {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "cell_lat", nullable = false)
    private int cellLat;

    @Column(name = "cell_lon", nullable = false)
    private int cellLon;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    /** HMAC от IP клиента ({@link ClientKeyHasher}); null — клиент неизвестен. */
    @Column(name = "client_key", length = 64)
    private String clientKey;

    protected DemandPin() {
    }

    public DemandPin(int cellLat, int cellLon, Instant createdAt, String clientKey) {
        this.cellLat = cellLat;
        this.cellLon = cellLon;
        this.createdAt = createdAt;
        this.clientKey = clientKey;
    }

    public Long getId() {
        return id;
    }
}
