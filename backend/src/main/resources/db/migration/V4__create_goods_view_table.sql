CREATE TABLE goods_view (
                            id BIGINT PRIMARY KEY AUTO_INCREMENT,
                            goods_id BIGINT NOT NULL,
                            viewer_id BIGINT NOT NULL,
                            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

                            CONSTRAINT uk_goods_view_goods_viewer UNIQUE (goods_id, viewer_id),
                            CONSTRAINT fk_goods_view_goods FOREIGN KEY (goods_id) REFERENCES goods(id),
                            CONSTRAINT fk_goods_view_viewer FOREIGN KEY (viewer_id) REFERENCES sys_user(id)
);