CREATE DATABASE IF NOT EXISTS template_service;
CREATE DATABASE IF NOT EXISTS notification_service;
CREATE USER IF NOT EXISTS 'user'@'%' IDENTIFIED BY 'supersecretpassword';
GRANT ALL PRIVILEGES ON template_service.* TO 'user'@'%';
GRANT ALL PRIVILEGES ON notification_service.* TO 'user'@'%';
FLUSH PRIVILEGES;
