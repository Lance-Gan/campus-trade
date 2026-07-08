package com.campus.trade.config;

import com.campus.trade.entity.SysAdmin;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.boot.CommandLineRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@RequiredArgsConstructor
public class DataInitializer implements CommandLineRunner {

    private final SysAdminRepository sysAdminRepository;
    private final PasswordEncoder passwordEncoder;

    @Override
    @Transactional
    public void run(String... args) {
        SysAdmin admin = sysAdminRepository.findByUsername("admin")
                .orElseGet(() -> {
                    SysAdmin newAdmin = new SysAdmin();
                    newAdmin.setUsername("admin");
                    newAdmin.setNickname("System Administrator");
                    newAdmin.setStatus(Status.ACTIVE);
                    return newAdmin;
                });

        if (admin.getPassword() == null || !admin.getPassword().startsWith("$2")) {
            admin.setPassword(passwordEncoder.encode("123456"));
            sysAdminRepository.save(admin);
            return;
        }

        if (admin.getPassword().contains("replace_this_with_bcrypt_later")) {
            admin.setPassword(passwordEncoder.encode("123456"));
            sysAdminRepository.save(admin);
        }
    }
}