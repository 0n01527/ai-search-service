import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PatchMeBody, SignupBody } from '@dmi/api-contract';
import { useContainer } from '../../providers';

export function useMe() {
  const { api } = useContainer();
  return useQuery({ queryKey: ['me'], queryFn: () => api.me(), staleTime: 60_000, retry: false });
}

export function useAuthActions() {
  const { api } = useContainer();
  const qc = useQueryClient();
  const set = (u: Awaited<ReturnType<typeof api.me>>) => qc.setQueryData(['me'], u);
  return {
    login: useMutation({ mutationFn: (a: { email: string; password: string }) => api.login(a.email, a.password), onSuccess: set }),
    signup: useMutation({ mutationFn: (b: SignupBody) => api.signup(b), onSuccess: set }),
    logout: useMutation({ mutationFn: () => api.logout(), onSuccess: () => { qc.clear(); set(null); } }),
    patchMe: useMutation({ mutationFn: (b: PatchMeBody) => api.patchMe(b), onSuccess: set }),
  };
}
