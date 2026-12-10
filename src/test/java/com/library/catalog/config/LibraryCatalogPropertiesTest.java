package com.library.catalog.config;

import com.library.catalog.LibraryCatalogApplication;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;

class LibraryCatalogPropertiesTest {

    private final ApplicationContextRunner contextRunner = new ApplicationContextRunner()
            .withUserConfiguration(TestConfig.class);

    @Configuration
    @EnableConfigurationProperties(LibraryCatalogProperties.class)
    static class TestConfig {
    }

    @Test
    @DisplayName("Binds externalized environment overrides into LibraryCatalogProperties without hardcoded values")
    void bindsEnvironmentOverridesCleanly() {
        contextRunner
                .withPropertyValues(
                        "library.catalog.max-borrow-limit=12",
                        "library.catalog.max-batch-scan-size=750",
                        "library.catalog.max-page-size=200",
                        "library.catalog.default-page-size=40",
                        "library.catalog.max-query-length=160",
                        "library.catalog.strict-runtime-type-check=false",
                        "library.catalog.daily-fine-amount=1.25",
                        "library.catalog.grace-period-days=21",
                        "library.catalog.max-fine-amount=75.00"
                )
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    LibraryCatalogProperties props = context.getBean(LibraryCatalogProperties.class);
                    assertThat(props.getMaxBorrowLimit()).isEqualTo(12);
                    assertThat(props.getMaxBatchScanSize()).isEqualTo(750);
                    assertThat(props.getMaxPageSize()).isEqualTo(200);
                    assertThat(props.getDefaultPageSize()).isEqualTo(40);
                    assertThat(props.getMaxQueryLength()).isEqualTo(160);
                    assertThat(props.isStrictRuntimeTypeCheck()).isFalse();
                    assertThat(props.getDailyFineAmount()).isEqualByComparingTo(new BigDecimal("1.25"));
                    assertThat(props.getGracePeriodDays()).isEqualTo(21);
                    assertThat(props.getMaxFineAmount()).isEqualByComparingTo(new BigDecimal("75.00"));
                });
    }

    @Test
    @DisplayName("Bootstraps full Spring Boot application context from application.yml defaults")
    void fullApplicationContextLoadsWithExternalizedDefaults() {
        new ApplicationContextRunner()
                .withUserConfiguration(LibraryCatalogApplication.class)
                .withPropertyValues(
                        "library.catalog.max-borrow-limit=5",
                        "library.catalog.max-batch-scan-size=500",
                        "library.catalog.max-page-size=100",
                        "library.catalog.default-page-size=20",
                        "library.catalog.max-query-length=120",
                        "library.catalog.strict-runtime-type-check=true",
                        "library.catalog.daily-fine-amount=0.50",
                        "library.catalog.grace-period-days=14",
                        "library.catalog.max-fine-amount=50.00",
                        "library.persistence.mode=in-memory",
                        "spring.sql.init.mode=never",
                        "spring.datasource.url=jdbc:h2:mem:props_ctx;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
                        "spring.datasource.driver-class-name=org.h2.Driver",
                        "spring.datasource.username=sa",
                        "spring.datasource.password="
                )
                .run(context -> assertThat(context).hasNotFailed());
    }
}
