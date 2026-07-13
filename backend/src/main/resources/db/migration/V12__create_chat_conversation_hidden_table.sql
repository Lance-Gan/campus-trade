CREATE TABLE chat_conversation_hidden (
                                          id BIGINT PRIMARY KEY AUTO_INCREMENT,
                                          user_id BIGINT NOT NULL,
                                          target_user_id BIGINT NOT NULL,
                                          goods_id BIGINT NOT NULL DEFAULT 0,
                                          hidden_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                                          CONSTRAINT uk_chat_conversation_hidden UNIQUE (user_id, target_user_id, goods_id),
                                          CONSTRAINT fk_chat_conversation_hidden_user FOREIGN KEY (user_id) REFERENCES sys_user(id),
                                          CONSTRAINT fk_chat_conversation_hidden_target FOREIGN KEY (target_user_id) REFERENCES sys_user(id)
);