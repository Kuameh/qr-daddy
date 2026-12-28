-- requestMagicLink also limits sign-in links per network, so one person can't have us email
-- thousands of different addresses. network is the asker's IPv4 address or IPv6 /64; it is
-- cleared once the link is too old to count. NULL when unknown (local runs) or cleared.

ALTER TABLE login_tokens ADD COLUMN network TEXT;

CREATE INDEX login_tokens_network_expires ON login_tokens (network, expires_at) WHERE network IS NOT NULL;
