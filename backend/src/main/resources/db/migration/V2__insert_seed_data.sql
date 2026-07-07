INSERT INTO sys_admin(username, password, nickname, status)
VALUES ('admin', '$2a$10$replace_this_with_bcrypt_later', 'System Administrator', 'ACTIVE');

INSERT INTO sys_user(username, password, nickname, status)
VALUES
    ('alice', '$2a$10$replace_this_with_bcrypt_later', 'Alice', 'ACTIVE'),
    ('bob', '$2a$10$replace_this_with_bcrypt_later', 'Bob', 'ACTIVE');

INSERT INTO category(name, sort_order, status) VALUES
                                                   ('Textbooks', 1, 'ACTIVE'),
                                                   ('Digital Electronics', 2, 'ACTIVE'),
                                                   ('Dorm Supplies', 3, 'ACTIVE'),
                                                   ('Clothing, Shoes and Bags', 4, 'ACTIVE'),
                                                   ('Sports Equipment', 5, 'ACTIVE'),
                                                   ('Transportation Tools', 6, 'ACTIVE'),
                                                   ('Daily Necessities', 7, 'ACTIVE'),
                                                   ('Others', 8, 'ACTIVE');

INSERT INTO notice(title, content, status)
VALUES (
           'Welcome to CampusTrade',
           'This platform is used for campus second-hand trading. Please communicate respectfully and stay safe during offline transactions.',
           'ACTIVE'
       );

INSERT INTO goods(seller_id, category_id, title, description, price, main_image, status)
VALUES
    (1, 1, 'Advanced Mathematics Textbook', 'Almost new and suitable for first-year students.', 20.00, '', 'ON_SALE'),
    (2, 2, 'Used Bluetooth Earbuds', 'Works normally and has good battery life.', 59.00, '', 'ON_SALE');