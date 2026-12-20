import { useMutation, useQueryClient } from "@tanstack/react-query";
import { anchorStatusQueryKey, refreshAnchorData } from "@/app/api";
import { commands } from "@/bindings";

export function useRunAnchorNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => commands.runAnchorNow(),
    onSuccess: (status) => {
      queryClient.setQueryData(anchorStatusQueryKey, status);
      void refreshAnchorData(queryClient);
    },
  });
}
