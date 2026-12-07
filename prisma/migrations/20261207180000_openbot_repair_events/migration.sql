BEGIN;
ALTER TABLE public.repair_status_history
    ADD COLUMN "selfAssigned" boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.notify_openbot_repair_history() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('maccell_openbot_repairs', NEW.id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER openbot_repair_event AFTER INSERT ON public.repair_status_history
FOR EACH ROW WHEN (
    NEW."selfAssigned"
    OR (NEW."fromStatusId" IS NULL AND NEW."toStatusId" = 1)
    OR (NEW."fromStatusId" IS NOT NULL AND NEW."fromStatusId" <> 10 AND NEW."toStatusId" = 10)
) EXECUTE FUNCTION public.notify_openbot_repair_history();
COMMIT;
