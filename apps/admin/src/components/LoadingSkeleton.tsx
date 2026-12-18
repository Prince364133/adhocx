"use client";

import React from "react";

export const TableLoadingSkeleton: React.FC<{
  rows?: number;
  columns?: number;
}> = ({ rows = 5, columns = 5 }) => {
  return (
    <div className="table-container">
      <table className="data-table">
        <thead>
          <tr>
            {[...Array(columns)].map((_, i) => (
              <th key={i}>
                <div
                  className={"admin-static-d70636ea60 animate-shimmer skeleton-line"}

                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...Array(rows)].map((_, rowIndex) => (
            <tr key={rowIndex}>
              {[...Array(columns)].map((_, colIndex) => (
                <td key={colIndex}>
                  <div
                    className={"admin-static-af49e29f61 animate-shimmer skeleton-line"}
                    style={{width: colIndex === 0 ? "80%" : "62%"}}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const CardLoadingSkeleton: React.FC<{ count?: number }> = ({
  count = 1,
}) => {
  return (
    <>
      {[...Array(count)].map((_, idx) => (
        <div key={idx} className="card flex flex-col gap-2 p-4">
          <div
            className={"admin-static-6b1b796935 animate-shimmer skeleton-line"}

          />
          <div
            className={"admin-static-8b03a8f7a4 animate-shimmer skeleton-line"}

          />
          <div
            className={"admin-static-2422507b23 animate-shimmer skeleton-line"}

          />
        </div>
      ))}
    </>
  );
};
