-- Run once as root on the MySQL server, 10.0.0.10 (see SETUP.md). Contains a password: do not share.
-- The app creates its own tables on first start.

CREATE DATABASE IF NOT EXISTS `task_management` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- '10.0.0.%' lets user1 log in from any computer on the 10.0.0.x network, over encryption only.
-- Creates the user, or resets its password if it already exists.
CREATE USER IF NOT EXISTS 'user1'@'10.0.0.%' IDENTIFIED BY 'Server@4567';
ALTER USER 'user1'@'10.0.0.%' IDENTIFIED BY 'Server@4567' REQUIRE SSL;
GRANT ALL PRIVILEGES ON `task_management`.* TO 'user1'@'10.0.0.%';

-- The folder that holds ca.pem, which the app needs for its encrypted connection.
SELECT @@datadir AS ca_pem_folder;
