import { Checkbox } from "@/components/ui/checkbox";

export function TrialModuleOption({ checked, disabled, onChange }: {
    checked: boolean;
    disabled: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <label className="col-span-full flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-sm">
            <Checkbox checked={checked} disabled={disabled} onCheckedChange={value => onChange(value === true)} />
            <span>
                <strong className="block">Módulo de prueba</strong>
                Uso temporal sin SKU ni proveedor. No descuenta stock.
            </span>
        </label>
    );
}
