ALTER TABLE orders
    ADD COLUMN receiver_name VARCHAR(120),
ADD COLUMN receiver_phone VARCHAR(30),
ADD COLUMN receiver_address VARCHAR(600);