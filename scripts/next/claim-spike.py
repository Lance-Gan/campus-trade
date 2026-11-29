"""Decision spike: race independent SQL clients on a single synthetic listing."""
from concurrent.futures import ThreadPoolExecutor
from subprocess import run
from threading import Barrier
from time import sleep

IMAGE = "postgres:18.7-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71"


def docker(*args):
    return run(["docker", *args], capture_output=True, text=True, check=True).stdout.strip()


def main():
    container = docker("run", "--rm", "-d", "--network", "none", "--label",
                       "org.campustrade.next=claim-spike", "--tmpfs", "/var/lib/postgresql",
                       "-e", "POSTGRES_HOST_AUTH_METHOD=trust", IMAGE)

    def sql(statement):
        return docker("exec", container, "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
                      "-U", "postgres", "-d", "postgres", "-c", statement)

    try:
        for _ in range(90):
            ready = run(["docker", "exec", container, "pg_isready", "-qh", "127.0.0.1"])
            if ready.returncode == 0:
                break
            sleep(1)
        else:
            raise RuntimeError("PostgreSQL did not start")

        sql("""
            CREATE TABLE trade(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                listing int NOT NULL, buyer int NOT NULL, state text NOT NULL
                CHECK (state IN ('RESERVED','HANDOFF_REPORTED','COMPLETED','CANCELLED','EXPIRED','LEGACY_PENDING_CONFIRM')));
            CREATE UNIQUE INDEX one_claim ON trade(listing)
                WHERE state IN ('LEGACY_PENDING_CONFIRM','RESERVED','HANDOFF_REPORTED','COMPLETED');
            CREATE TABLE outbox(trade_id bigint PRIMARY KEY REFERENCES trade);
        """)
        # Only an inserted claim can produce its corresponding committed event.
        def claim(buyer):
            return sql(f"""WITH won AS (
                INSERT INTO trade(listing,buyer,state) VALUES(1,{buyer},'RESERVED')
                ON CONFLICT DO NOTHING RETURNING id)
                INSERT INTO outbox SELECT id FROM won RETURNING trade_id""")

        rendezvous = Barrier(12)

        def race(buyer):
            rendezvous.wait(timeout=15)
            return claim(buyer)

        with ThreadPoolExecutor(max_workers=12) as workers:
            winners = list(filter(None, workers.map(race, range(1, 13))))
        assert len(winners) == 1
        assert sql("SELECT count(*) FROM outbox") == "1"
        sql("UPDATE trade SET state='CANCELLED' WHERE listing=1")
        assert claim(13)
        sql("UPDATE trade SET state='COMPLETED' WHERE buyer=13")
        assert not claim(14)
        sql("""BEGIN;
            INSERT INTO trade(listing,buyer,state) VALUES(2,15,'RESERVED');
            INSERT INTO outbox SELECT id FROM trade WHERE listing=2;
            ROLLBACK;""")
        assert sql("SELECT count(*) FROM trade WHERE listing=2") == "0"
        assert sql("SELECT count(*) FROM outbox") == "2"
        print(f"PostgreSQL {sql('SHOW server_version')}: 12 contenders, 1 claim, 1 initial event; "
              "cancellation released claim, completion retained claim, rollback left no extra rows.")
    finally:
        docker("stop", container)


if __name__ == "__main__":
    main()
