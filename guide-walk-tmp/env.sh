# Own site of the lane guide-walk: database, storage and port
export DATABASE_URL='postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_lane_guide_walk'
export HMAC_SECRET='only-for-tests-xxxxxxxxxxxxxxxxx'
export TRUSTED_IP_HEADER='x-real-ip'
export NODE_ENV='production'
export STORAGE_DRIVER='local'
export STORAGE_LOCAL_DIR='/private/tmp/claude-501/s/600476015816/scratchpad/lane-guide-walk-storage'
export CHECKPOINT_DISABLE=1
export NEXT_TELEMETRY_DISABLED=1
export GW_PORT=3250
