CREATE TABLE email_outbox (
                              id BIGINT PRIMARY KEY AUTO_INCREMENT,
                              recipient_user_id BIGINT NULL,
                              recipient_email VARCHAR(254) NOT NULL,
                              email_type VARCHAR(50) NOT NULL,
                              subject VARCHAR(200) NOT NULL,
                              text_body LONGTEXT NOT NULL,
                              html_body LONGTEXT NOT NULL,
                              status VARCHAR(30) NOT NULL,
                              attempt_count INT NOT NULL DEFAULT 0,
                              max_attempts INT NOT NULL DEFAULT 5,
                              next_attempt_at DATETIME NOT NULL,
                              locked_at DATETIME NULL,
                              sent_at DATETIME NULL,
                              last_error VARCHAR(1000) NULL,
                              created_by_admin_id BIGINT NULL,
                              deduplication_key VARCHAR(150) NULL,
                              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                              updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
                                  ON UPDATE CURRENT_TIMESTAMP,

                              CONSTRAINT uk_email_outbox_deduplication
                                  UNIQUE (deduplication_key),

                              CONSTRAINT fk_email_outbox_user
                                  FOREIGN KEY (recipient_user_id)
                                      REFERENCES sys_user(id),

                              CONSTRAINT fk_email_outbox_admin
                                  FOREIGN KEY (created_by_admin_id)
                                      REFERENCES sys_admin(id)
);

CREATE INDEX idx_email_outbox_delivery
    ON email_outbox(status, next_attempt_at, id);

CREATE INDEX idx_email_outbox_recipient
    ON email_outbox(recipient_user_id, created_at);

CREATE INDEX idx_email_outbox_created
    ON email_outbox(created_at);