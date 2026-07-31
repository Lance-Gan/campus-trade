CREATE TABLE notification (
                              id BIGINT PRIMARY KEY AUTO_INCREMENT,
                              recipient_user_id BIGINT NOT NULL,
                              sender_admin_id BIGINT NULL,

                              type VARCHAR(50) NOT NULL,
                              severity VARCHAR(20) NOT NULL,

                              title VARCHAR(200) NOT NULL,
                              content TEXT NOT NULL,
                              action_url VARCHAR(500) NULL,

                              source_type VARCHAR(50) NULL,
                              source_id BIGINT NULL,

                              read_at DATETIME NULL,
                              archived_at DATETIME NULL,
                              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                              CONSTRAINT fk_notification_recipient
                                  FOREIGN KEY (recipient_user_id)
                                      REFERENCES sys_user(id),

                              CONSTRAINT fk_notification_sender_admin
                                  FOREIGN KEY (sender_admin_id)
                                      REFERENCES sys_admin(id)
);

CREATE INDEX idx_notification_inbox
    ON notification (
                     recipient_user_id,
                     archived_at,
                     created_at
        );

CREATE INDEX idx_notification_unread
    ON notification (
                     recipient_user_id,
                     read_at,
                     archived_at
        );

CREATE INDEX idx_notification_source
    ON notification (
                     source_type,
                     source_id
        );