package ru.taksi.demand;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;

public interface DemandPinRepository extends JpaRepository<DemandPin, Long> {

    /** Пины в квадрате ячеек [minLat..maxLat] × [minLon..maxLon] не старше {@code since}. */
    @Query("""
            select count(p) from DemandPin p
            where p.cellLat between :minLat and :maxLat
              and p.cellLon between :minLon and :maxLon
              and p.createdAt >= :since
            """)
    long countInCells(@Param("minLat") int minLat, @Param("maxLat") int maxLat,
                      @Param("minLon") int minLon, @Param("maxLon") int maxLon,
                      @Param("since") Instant since);

    /** Есть ли пин этого клиента в квадрате ячеек не старше {@code since}. */
    @Query("""
            select count(p) > 0 from DemandPin p
            where p.clientKey = :clientKey
              and p.cellLat between :minLat and :maxLat
              and p.cellLon between :minLon and :maxLon
              and p.createdAt >= :since
            """)
    boolean existsClientPinInCells(@Param("clientKey") String clientKey,
                                   @Param("minLat") int minLat, @Param("maxLat") int maxLat,
                                   @Param("minLon") int minLon, @Param("maxLon") int maxLon,
                                   @Param("since") Instant since);

    /**
     * Сериализует проверку «был ли пин» + запись для одного клиента до конца транзакции:
     * параллельные запросы одного клиента не запишут два пина. Разные клиенты друг друга не ждут.
     */
    @Query(value = "select count(*) from (select pg_advisory_xact_lock(hashtext(:clientKey))) as l", nativeQuery = true)
    long lockClient(@Param("clientKey") String clientKey);

    @Modifying
    @Query("delete from DemandPin p where p.createdAt < :before")
    int deleteOlderThan(@Param("before") Instant before);
}
