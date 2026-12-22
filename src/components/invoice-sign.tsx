// Company stamp + authorised signature printed on issued bills (both invoice formats and the share link).
// Not shown on drafts or cancelled bills: a stamp and signature mean "this bill is issued by us".

export const DEFAULT_STAMP = "/brand/house-of-aalat-stamp.png";
export const DEFAULT_SIGNATURE = "/brand/authorised-signature.png";

export type SignSettings = {
  showStamp?: boolean;
  showSignature?: boolean;
  stampImage?: string; // uploaded replacement (data URL); empty = the House of Aalat stamp
  signatureImage?: string; // uploaded replacement (data URL); empty = the default signature
};

export function signParts(s: SignSettings | undefined, status: string) {
  const issued = status !== "draft" && status !== "cancelled";
  return {
    stamp: issued && s?.showStamp !== false ? s?.stampImage || DEFAULT_STAMP : "",
    signature: issued && s?.showSignature !== false ? s?.signatureImage || DEFAULT_SIGNATURE : "",
  };
}

/** Stamp with the signature written over it. Width follows the parent; height is fixed so the layout never jumps. */
export function StampSignature({ settings, status, align = "right", className = "" }: { settings?: SignSettings; status: string; align?: "right" | "center"; className?: string }) {
  const { stamp, signature } = signParts(settings, status);
  if (!stamp && !signature) return null;
  const side = align === "right" ? "right-0" : "left-1/2 -translate-x-1/2";
  return (
    <div className={`relative h-[72px] w-full sm:h-[96px] ${className}`} aria-label="Company stamp and authorised signature">
      {stamp && (
        <img
          src={stamp}
          alt="Company stamp"
          className={`absolute bottom-0.5 max-h-[20px] w-auto max-w-[80%] -rotate-[3deg] object-contain opacity-90 mix-blend-multiply sm:max-h-[26px] ${side}`}
        />
      )}
      {signature && (
        <img
          src={signature}
          alt="Authorised signature"
          className={`absolute bottom-[12px] h-[60px] w-auto max-w-[92%] object-contain mix-blend-multiply sm:bottom-[16px] sm:h-[80px] ${align === "right" ? "right-[4%]" : "left-1/2 -translate-x-1/2"}`}
        />
      )}
    </div>
  );
}
