package com.campus.trade.integration;

import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysUserRepository;
import io.minio.BucketExistsArgs;
import io.minio.MinioClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.mysql.MySQLContainer;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertTrue;

@Testcontainers
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CampusTradeApplicationIntegrationTest {

    @Container
    @ServiceConnection
    static final MySQLContainer MYSQL =
            new MySQLContainer("mysql:8.4")
                    .withDatabaseName("campus_trade_test")
                    .withUsername("test")
                    .withPassword("test");

    @Container
    @ServiceConnection(name = "redis")
    static final GenericContainer<?> REDIS =
            new GenericContainer<>("redis:7.2-alpine")
                    .withExposedPorts(6379);

    @MockitoBean
    private MinioClient minioClient;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private SysUserRepository sysUserRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @BeforeEach
    void setUp() throws Exception {
        when(minioClient.bucketExists(
                any(BucketExistsArgs.class)
        )).thenReturn(true);

        deleteUserIfExists("integration_user");
        deleteUserIfExists("disabled_user");
    }

    @Test
    void contextShouldLoad() {
        assertNotNull(mockMvc);
        assertNotNull(jdbcTemplate);
        assertNotNull(sysUserRepository);
    }

    @Test
    void flywayShouldCreateCoreTables() {
        Integer tableCount = jdbcTemplate.queryForObject(
                """
                select count(*)
                from information_schema.tables
                where table_schema = database()
                  and table_name in (
                    'sys_user',
                    'goods',
                    'orders',
                    'notification'
                  )
                """,
                Integer.class
        );

        assertEquals(4, tableCount);
    }

    @Test
    void shouldRegisterUserAndEncodePassword()
            throws Exception {
        mockMvc.perform(
                        post("/api/auth/user/register")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {
                                          "username": "integration_user",
                                          "password": "Password123",
                                          "nickname": "Integration User"
                                        }
                                        """
                                )
                )
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        SysUser savedUser = sysUserRepository
                .findByUsername("integration_user")
                .orElseThrow();

        assertEquals(
                Status.ACTIVE,
                savedUser.getStatus()
        );

        assertFalse(
                savedUser.getPassword()
                        .equals("Password123")
        );

        assertEquals(
                true,
                passwordEncoder.matches(
                        "Password123",
                        savedUser.getPassword()
                )
        );
    }

    @Test
    void shouldRejectDuplicateUsername()
            throws Exception {
        SysUser existingUser = new SysUser();

        existingUser.setUsername("integration_user");
        existingUser.setPassword(
                passwordEncoder.encode("Password123")
        );
        existingUser.setNickname("Existing User");
        existingUser.setStatus(Status.ACTIVE);

        sysUserRepository.saveAndFlush(existingUser);

        mockMvc.perform(
                        post("/api/auth/user/register")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {
                                          "username": "integration_user",
                                          "password": "Password456",
                                          "nickname": "Another User"
                                        }
                                        """
                                )
                )
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").isNotEmpty());
    }

    @Test
    void shouldReturnDedicatedErrorForDisabledUser()
            throws Exception {
        SysUser disabledUser = new SysUser();

        disabledUser.setUsername("disabled_user");
        disabledUser.setPassword(
                passwordEncoder.encode("Password123")
        );
        disabledUser.setNickname("Disabled User");
        disabledUser.setStatus(Status.DISABLED);

        sysUserRepository.saveAndFlush(disabledUser);

        mockMvc.perform(
                        post("/api/auth/user/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        """
                                        {
                                          "username": "disabled_user",
                                          "password": "Password123"
                                        }
                                        """
                                )
                )
                .andExpect(status().isUnauthorized())
                .andExpect(
                        jsonPath("$.message")
                                .value("Account is disabled.")
                );
    }

    @Test
    void anonymousUserShouldNotAccessAdminDashboard()
            throws Exception {
        mockMvc.perform(
                        get("/api/admin/dashboard/summary")
                )
                .andExpect(status().is4xxClientError());
    }

    @Test
    void healthEndpointShouldBeAvailable()
            throws Exception {
        mockMvc.perform(
                        get("/actuator/health")
                )
                .andExpect(status().isOk())
                .andExpect(
                        jsonPath("$.status")
                                .value("UP")
                );
    }

    @Test
    void flywayShouldCreateMessagingTables() {
        List<String> tables = jdbcTemplate.queryForList(
                """
                select table_name
                from information_schema.tables
                where table_schema = database()
                  and table_name in (
                    'chat_message',
                    'chat_conversation_hidden',
                    'notification'
                  )
                """,
                String.class
        );

        assertTrue(
                tables.containsAll(
                        Set.of(
                                "chat_message",
                                "chat_conversation_hidden",
                                "notification"
                        )
                )
        );
    }

    private void deleteUserIfExists(
            String username
    ) {
        Optional<SysUser> existingUser =
                sysUserRepository.findByUsername(username);

        existingUser.ifPresent(
                sysUserRepository::delete
        );

        sysUserRepository.flush();
    }
}
