ALTER TABLE chat_messages
    ADD COLUMN attachment_file_id UUID,
    ADD COLUMN attachment_start_line INTEGER,
    ADD COLUMN attachment_end_line INTEGER,
    ADD CONSTRAINT chat_message_attachment_range CHECK (
        (attachment_file_id IS NULL AND attachment_start_line IS NULL AND attachment_end_line IS NULL)
        OR (role = 'user' AND attachment_file_id IS NOT NULL AND attachment_start_line IS NOT NULL
            AND attachment_end_line IS NOT NULL AND attachment_start_line >= 1
            AND attachment_end_line >= attachment_start_line)
    );
