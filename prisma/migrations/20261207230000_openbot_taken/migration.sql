BEGIN;
-- Historical rows retain false. Replay includes only movements after activation.
ALTER TABLE public.repair_status_history ADD COLUMN "openbotTaken" boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.capture_openbot_taken() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW."openbotTaken" := NEW."toStatusId" = 2 AND NEW."fromStatusId" IS DISTINCT FROM 2;
    RETURN NEW;
END;
$$;

CREATE TRIGGER capture_openbot_taken BEFORE INSERT ON public.repair_status_history
FOR EACH ROW EXECUTE FUNCTION public.capture_openbot_taken();
CREATE FUNCTION public.notify_openbot_taken() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('maccell_openbot_repairs', NEW.id || '_taken');
    RETURN NULL;
END;
$$;

CREATE TRIGGER notify_openbot_taken AFTER INSERT ON public.repair_status_history
FOR EACH ROW WHEN (NEW."openbotTaken") EXECUTE FUNCTION public.notify_openbot_taken();
COMMIT;
