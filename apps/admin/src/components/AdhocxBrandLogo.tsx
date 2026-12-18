import React from "react";

interface AdhocxBrandLogoProps {
  variant?: "full" | "icon";
  size?: number;
  subtitle?: string;
  className?: string;
}

export const AdhocxBrandIcon: React.FC<{
  size?: number;
  className?: string;
}> = ({ size = 36, className = "" }) => {
  return (
    <div
      className={"admin-static-a289761490 " + (className)}
      style={{width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.44}px`}}
    >
      <span>A</span>
      <span className="admin-static-4a2fb7cde8">X</span>
    </div>
  );
};

export const AdhocxBrandLogo: React.FC<AdhocxBrandLogoProps> = ({
  variant = "full",
  size = 36,
  subtitle = "Control Portal",
  className = "",
}) => {
  if (variant === "icon") {
    return <AdhocxBrandIcon size={size} className={className} />;
  }

  return (
    <div
      className={"admin-static-b7e14a38fe " + (className)}

    >
      <div
        className={"admin-static-97498e97d5 font-black flex items-center"}
        style={{fontSize: `${(size / 36) * 1.55}rem`}}
      >
        <span className="text-primary">Adhoc</span>
        <span className={"admin-static-4a2fb7cde8 font-black"} >
          X
        </span>
      </div>
      {subtitle && (
        <div
          className={"admin-static-6b41446aba text-muted uppercase font-bold mt-1"}
          style={{fontSize: `${(size / 36) * 0.65}rem`}}
        >
          {subtitle}
        </div>
      )}
    </div>
  );
};
