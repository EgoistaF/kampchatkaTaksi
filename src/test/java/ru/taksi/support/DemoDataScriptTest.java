package ru.taksi.support;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.context.ActiveProfiles;
import ru.taksi.dispatch.DispatchService;
import ru.taksi.dispatch.DispatchService.GroupReport;
import ru.taksi.order.OrderService;

import javax.sql.DataSource;
import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Регрессия (ревью этапа 6, находка 2): repeatable-миграция демо-данных перезапускается Flyway при каждом
 * изменении файла. Раньше она делала DELETE демо-водителей, на которых уже ссылаются заказы, — и приложение
 * с профилем demo переставало запускаться (нарушение внешнего ключа).
 */
@SpringBootTest
@ActiveProfiles("test")
@Import(TestClockConfig.class)
class DemoDataScriptTest {

    private static final ClassPathResource SCRIPT = new ClassPathResource("db/demo/R__demo_drivers.sql");

    @Autowired
    DataSource dataSource;
    @Autowired
    JdbcTemplate jdbc;
    @Autowired
    OrderService orders;
    @Autowired
    DispatchService dispatch;
    @Autowired
    MutableClock clock;

    @BeforeEach
    void setUp() {
        clock.set(TestClockConfig.T0);
        TestDb.clean(jdbc);
    }

    private void runDemoScript() {
        new ResourceDatabasePopulator(SCRIPT).execute(dataSource);
    }

    private long demoDrivers() {
        Long n = jdbc.queryForObject("SELECT count(*) FROM driver WHERE full_name LIKE 'Демо %'", Long.class);
        return n == null ? 0 : n;
    }

    @Test
    void rerunWithDemoDriverReferencedByOrdersSucceeds() {
        runDemoScript();
        long busyDriver = jdbc.queryForObject(
                "SELECT id FROM driver WHERE full_name = 'Демо Бишкек 1'", Long.class);

        // Демо-водитель получает заказ: на него ссылаются ride_order и order_event, он BUSY.
        long passenger = TestDb.insertPassenger(jdbc, "+996555700001");
        UUID quote = TestDb.insertQuote(jdbc, "BISHKEK", "ECONOM", 42.8765, 74.6037, TestClockConfig.T0);
        UUID order = orders.createOrder(passenger, "k", quote).order().id();
        orders.assignDriver(order, busyDriver);

        runDemoScript();   // как Flyway после изменения файла

        assertThat(demoDrivers()).isEqualTo(21);
        assertThat(jdbc.queryForObject("SELECT id FROM driver WHERE full_name = 'Демо Бишкек 1'", Long.class))
                .isEqualTo(busyDriver);                                    // тот же водитель, не пересоздан
        assertThat(jdbc.queryForObject("SELECT status FROM driver WHERE id = ?", String.class, busyDriver))
                .isEqualTo("BUSY");                                        // занятого водителя не «освободили»
        assertThat(jdbc.queryForObject("SELECT driver_id FROM ride_order WHERE id = ?", Long.class, order))
                .isEqualTo(busyDriver);
    }

    @Test
    void scriptIsIdempotent() {
        runDemoScript();
        runDemoScript();
        assertThat(demoDrivers()).isEqualTo(21);
        assertThat(jdbc.queryForObject(
                "SELECT count(DISTINCT full_name) FROM driver WHERE full_name LIKE 'Демо %'", Long.class)).isEqualTo(21);
    }

    /** Свободный демо-водитель, сдвинутый в ходе демонстрации, возвращается на исходную точку из файла. */
    @Test
    void freeDemoDriversAreResetToFilePositions() {
        runDemoScript();
        jdbc.update("UPDATE driver SET lat = 42.9, lon = 74.7 WHERE full_name = 'Демо Бишкек 2'");

        runDemoScript();

        assertThat(jdbc.queryForObject("SELECT lat FROM driver WHERE full_name = 'Демо Бишкек 2'", Double.class))
                .isEqualTo(42.8760);
    }

    /**
     * Регрессия демо-сценария (scripts/demo.sh, «Слайд 8 на карте»): на позициях московских демо-водителей
     * венгерский алгоритм должен выигрывать у жадного. Если кто-то сдвинет водителей в R__demo_drivers.sql,
     * на защите отчёт покажет «подача X мин (жадно было бы X)», и пример перестанет что-либо доказывать.
     * Точки заказов — те же, что в demo.sh.
     */
    @Test
    void moscowDemoPositionsShowHungarianAdvantage() {
        runDemoScript();
        UUID first = demoOrder("+79990000001", 37.6333);    // заказ А: 1 км восточнее водителя 1, создан первым
        UUID second = demoOrder("+79990000002", 37.5934);   // заказ Б: 1,5 км западнее водителя 1

        GroupReport moscow = dispatch.runRound().groups().stream()
                .filter(g -> g.city().equals("MOSCOW")).findFirst().orElseThrow();

        assertThat(moscow.assignments()).hasSize(2);
        // жадно: А–1 (1 км) + Б–2 (4 км) = 5 км; оптимально: А–2 (1,5 км) + Б–1 (1,5 км) = 3 км; 3,25 мин на км
        assertThat(moscow.totalPickupMin()).isCloseTo(9.8, org.assertj.core.api.Assertions.within(0.3));
        assertThat(moscow.greedyTotalPickupMin()).isCloseTo(16.3, org.assertj.core.api.Assertions.within(0.3));
        assertThat(driverName(first)).isEqualTo("Демо Водитель 2");
        assertThat(driverName(second)).isEqualTo("Демо Водитель 1");
    }

    /**
     * Риск: тариф есть в справочнике, а свободного демо-водителя в нём нет — на защите заказ «Бизнес»
     * висит в поиске и через 5 минут отменяется системой. Проверяем каждый активный тариф каждого города.
     */
    @Test
    void everyActiveTariffHasFreeDemoDriver() {
        runDemoScript();
        assertThat(jdbc.queryForList(
                "SELECT t.city_code || '/' || t.code FROM tariff t WHERE t.active AND NOT EXISTS ("
                        + " SELECT 1 FROM driver d WHERE d.city_code = t.city_code AND d.tariff_code = t.code"
                        + " AND d.status = 'FREE' AND d.full_name LIKE 'Демо %')", String.class))
                .isEmpty();
    }

    /** Пассажиру на защите показываем машину и номер: у каждого демо-водителя они должны быть заполнены. */
    @Test
    void everyDemoDriverHasCar() {
        runDemoScript();
        assertThat(jdbc.queryForList("SELECT full_name FROM driver WHERE full_name LIKE 'Демо %'"
                + " AND (car_model IS NULL OR car_color IS NULL OR car_plate IS NULL)", String.class)).isEmpty();
    }

    /** Заказ в новом тарифе V11 получает водителя своего тарифа, а не «Эконома». */
    @Test
    void businessOrderGetsBusinessDriver() {
        runDemoScript();
        long passenger = TestDb.insertPassenger(jdbc, "+996555700002");
        UUID quote = TestDb.insertQuote(jdbc, "BISHKEK", "BUSINESS", 42.8765, 74.6037, TestClockConfig.T0);
        UUID order = orders.createOrder(passenger, "k", quote).order().id();

        dispatch.runRound();

        assertThat(driverName(order)).isEqualTo("Демо Бишкек 7");
    }

    private UUID demoOrder(String phone, double fromLon) {
        clock.advance(Duration.ofSeconds(1));   // однозначный порядок создания: жадный выбор идёт по нему
        long passenger = TestDb.insertPassenger(jdbc, phone);
        UUID quote = TestDb.insertQuote(jdbc, "MOSCOW", "ECONOM", 55.7558, fromLon, clock.instant());
        return orders.createOrder(passenger, "k", quote).order().id();
    }

    private String driverName(UUID order) {
        return jdbc.queryForObject(
                "SELECT d.full_name FROM ride_order o JOIN driver d ON d.id = o.driver_id WHERE o.id = ?",
                String.class, order);
    }
}
