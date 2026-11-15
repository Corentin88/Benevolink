import { useRef, useEffect, useState } from "react";
import type { UseFormWatch, UseFormSetValue } from "react-hook-form";
import type { CreateClubForm } from "../interfaces/CreateClubForm";
import { useGetDomain } from "../services/hooks/use-domain.service";

interface DomainSelectorProps {
  watch: UseFormWatch<CreateClubForm>;
  setValue: UseFormSetValue<CreateClubForm>;
  error?: string;
}


const DomainSelector = ({ watch, setValue, error }: DomainSelectorProps) => {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const {data : domains = []} = useGetDomain();
  // Gestion du clic en dehors du dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleDomainToggle = (domainName: string) => {
    const selected = watch("domains") || [];
    if (selected.includes(domainName)) {
      setValue("domains", selected.filter((domaine) => domaine !== domainName));
    } else {
      setValue("domains", [...selected, domainName]);
    }
  };

  return (
    <div>
      <label className="text-sm font-medium text-black block mb-2">
        Domaines d'activité <span className="text-red-500">*</span>
      </label>

      <div className="relative" ref={dropdownRef}>
        <button
          type="button"
          className="w-1/2 border text-black rounded-md p-2 text-left"
          onClick={() => setOpen(!open)}
        >
          {watch("domains")?.length
            ? watch("domains").join(", ")
            : "Sélectionner un ou des domaines"}
        </button>

        {open && (
          <div className="absolute mt-1 w-1/2 max-h-60 overflow-auto rounded-md border border-gray-50 bg-white shadow-lg z-10">
            {domains.map((domain) => (
              <label
                key={domain.name}
                className="flex items-center gap-2 p-2 cursor-pointer text-black hover:bg-gray-100"
              >
                <input
                  type="checkbox"
                  checked={watch("domains")?.includes(domain.name) || false}
                  onChange={() => handleDomainToggle(domain.name)}
                  className="w-4 h-4 border-gray-300 rounded accent-green-600 "
                />
                <span>{domain.name}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {error && (
        <span className="text-red-500 text-xs mt-1 block">
          {error}
        </span>
      )}
    </div>
  );
};

export default DomainSelector;
