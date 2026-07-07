CREATE TABLE sys_user (
                          id BIGINT PRIMARY KEY AUTO_INCREMENT,
                          username VARCHAR(50) NOT NULL UNIQUE,
                          password VARCHAR(255) NOT NULL,
                          nickname VARCHAR(50),
                          avatar VARCHAR(500),
                          phone VARCHAR(30),
                          email VARCHAR(120),
                          status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
                          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE sys_admin (
                           id BIGINT PRIMARY KEY AUTO_INCREMENT,
                           username VARCHAR(50) NOT NULL UNIQUE,
                           password VARCHAR(255) NOT NULL,
                           nickname VARCHAR(50),
                           avatar VARCHAR(500),
                           status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
                           created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                           updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE category (
                          id BIGINT PRIMARY KEY AUTO_INCREMENT,
                          name VARCHAR(50) NOT NULL,
                          sort_order INT NOT NULL DEFAULT 0,
                          status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
                          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE goods (
                       id BIGINT PRIMARY KEY AUTO_INCREMENT,
                       seller_id BIGINT NOT NULL,
                       category_id BIGINT,
                       title VARCHAR(120) NOT NULL,
                       description TEXT,
                       price DECIMAL(10,2) NOT NULL,
                       main_image VARCHAR(500),
                       status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
                       view_count INT NOT NULL DEFAULT 0,
                       created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                       updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

                       CONSTRAINT fk_goods_seller FOREIGN KEY (seller_id) REFERENCES sys_user(id),
                       CONSTRAINT fk_goods_category FOREIGN KEY (category_id) REFERENCES category(id)
);

CREATE TABLE notice (
                        id BIGINT PRIMARY KEY AUTO_INCREMENT,
                        title VARCHAR(120) NOT NULL,
                        content TEXT,
                        status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
                        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE banner (
                        id BIGINT PRIMARY KEY AUTO_INCREMENT,
                        title VARCHAR(120),
                        image_url VARCHAR(500) NOT NULL,
                        link_url VARCHAR(500),
                        sort_order INT NOT NULL DEFAULT 0,
                        status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
                        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE collect (
                         id BIGINT PRIMARY KEY AUTO_INCREMENT,
                         user_id BIGINT NOT NULL,
                         goods_id BIGINT NOT NULL,
                         created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                         CONSTRAINT uk_collect_user_goods UNIQUE (user_id, goods_id),
                         CONSTRAINT fk_collect_user FOREIGN KEY (user_id) REFERENCES sys_user(id),
                         CONSTRAINT fk_collect_goods FOREIGN KEY (goods_id) REFERENCES goods(id)
);

CREATE TABLE address (
                         id BIGINT PRIMARY KEY AUTO_INCREMENT,
                         user_id BIGINT NOT NULL,
                         receiver_name VARCHAR(50) NOT NULL,
                         phone VARCHAR(30) NOT NULL,
                         detail VARCHAR(255) NOT NULL,
                         is_default BOOLEAN NOT NULL DEFAULT FALSE,
                         created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                         updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

                         CONSTRAINT fk_address_user FOREIGN KEY (user_id) REFERENCES sys_user(id)
);

CREATE TABLE orders (
                        id BIGINT PRIMARY KEY AUTO_INCREMENT,
                        order_no VARCHAR(64) NOT NULL UNIQUE,
                        goods_id BIGINT NOT NULL,
                        buyer_id BIGINT NOT NULL,
                        seller_id BIGINT NOT NULL,
                        address_id BIGINT,
                        amount DECIMAL(10,2) NOT NULL,
                        status VARCHAR(30) NOT NULL DEFAULT 'WAIT_CONFIRM',
                        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

                        CONSTRAINT fk_orders_goods FOREIGN KEY (goods_id) REFERENCES goods(id),
                        CONSTRAINT fk_orders_buyer FOREIGN KEY (buyer_id) REFERENCES sys_user(id),
                        CONSTRAINT fk_orders_seller FOREIGN KEY (seller_id) REFERENCES sys_user(id),
                        CONSTRAINT fk_orders_address FOREIGN KEY (address_id) REFERENCES address(id)
);

CREATE TABLE chat_message (
                              id BIGINT PRIMARY KEY AUTO_INCREMENT,
                              sender_id BIGINT NOT NULL,
                              receiver_id BIGINT NOT NULL,
                              goods_id BIGINT,
                              content TEXT,
                              message_type VARCHAR(30) NOT NULL DEFAULT 'TEXT',
                              image_url VARCHAR(500),
                              read_status VARCHAR(30) NOT NULL DEFAULT 'UNREAD',
                              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                              CONSTRAINT fk_chat_sender FOREIGN KEY (sender_id) REFERENCES sys_user(id),
                              CONSTRAINT fk_chat_receiver FOREIGN KEY (receiver_id) REFERENCES sys_user(id),
                              CONSTRAINT fk_chat_goods FOREIGN KEY (goods_id) REFERENCES goods(id)
);