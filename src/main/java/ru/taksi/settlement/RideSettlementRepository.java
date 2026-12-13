package ru.taksi.settlement;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface RideSettlementRepository extends JpaRepository<RideSettlement, UUID> {

    Optional<RideSettlement> findByOrderIdAndDriverId(UUID orderId, Long driverId);

    /** Под блокировкой строки: два параллельных «оставить чаевые» не перезапишут друг друга. */
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from RideSettlement s where s.orderId = :orderId")
    java.util.Optional<RideSettlement> findForUpdate(@Param("orderId") java.util.UUID orderId);

    /** Итоги водителя за период — суммирование в БД, без загрузки поездок в память. */
    @Query("""
            select new ru.taksi.settlement.EarningsTotals(
                s.currency, count(s), sum(s.amount), sum(s.serviceFee), sum(s.parkFee),
                sum(s.incomeTax), sum(s.socialFee), sum(s.fuelCost), sum(s.driverNet), sum(s.tip))
            from RideSettlement s
            where s.driverId = :driverId and s.createdAt >= :from and s.createdAt < :to
            group by s.currency
            order by s.currency
            """)
    List<EarningsTotals> totals(@Param("driverId") Long driverId,
                                               @Param("from") Instant from, @Param("to") Instant to);
}
