CREATE TABLE chat_message (

                              id BIGINT PRIMARY KEY AUTO_INCREMENT,

                              sender_id BIGINT NOT NULL,

                              receiver_id BIGINT NOT NULL,

                              goods_id BIGINT NULL,

                              content TEXT NULL,

                              message_type VARCHAR(30) NOT NULL DEFAULT 'TEXT',

                              image_url VARCHAR(500) NULL,

                              read_status VARCHAR(30) NOT NULL DEFAULT 'UNREAD',

                              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                              INDEX idx_chat_message_sender_id (sender_id),

                              INDEX idx_chat_message_receiver_id (receiver_id),

                              INDEX idx_chat_message_goods_id (goods_id),

                              INDEX idx_chat_message_created_at (created_at),

                              CONSTRAINT fk_chat_message_sender

                                  FOREIGN KEY (sender_id) REFERENCES sys_user(id),

                              CONSTRAINT fk_chat_message_receiver

                                  FOREIGN KEY (receiver_id) REFERENCES sys_user(id),

                              CONSTRAINT fk_chat_message_goods

                                  FOREIGN KEY (goods_id) REFERENCES goods(id)

);