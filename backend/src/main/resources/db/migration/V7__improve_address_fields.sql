ALTER TABLE address
    ADD COLUMN full_name VARCHAR(120),
ADD COLUMN address_line1 VARCHAR(255),
ADD COLUMN address_line2 VARCHAR(255),
ADD COLUMN suburb VARCHAR(120),
ADD COLUMN state VARCHAR(50),
ADD COLUMN postcode VARCHAR(20),
ADD COLUMN country VARCHAR(80) NOT NULL DEFAULT 'Australia';

UPDATE address
SET
    full_name = receiver_name,
    address_line1 = detail,
    address_line2 = '',
    suburb = region,
    state = 'VIC',
    postcode = '',
    country = 'Australia'
WHERE full_name IS NULL;