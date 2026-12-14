import { useCallback, useEffect, useState } from 'react';
import {
  createAssociation,
  createTeam,
  deleteAssociation,
  deleteTeam,
  subscribeAssociations,
  updateAssociation,
  updateTeam,
} from '../data/associations';
import type { AssociationData } from '../data/associations';
import type { Association, Team } from './associations';

export type AssociationStatus = AssociationData & {
  loading: boolean;
  error: string | null;
  action: <T>(operation: () => Promise<T>) => Promise<T | null>;
  createTeam: (input: Omit<Team, 'id'>) => Promise<string | null>;
  updateTeam: (id: string, input: Partial<Omit<Team, 'id'>>) => Promise<void | null>;
  deleteTeam: (id: string) => Promise<void | null>;
  createAssociation: (input: Omit<Association, 'id'>) => Promise<string | null>;
  updateAssociation: (id: string, input: Partial<Omit<Association, 'id'>>) => Promise<void | null>;
  deleteAssociation: (id: string) => Promise<void | null>;
};

export function useAssociations(groupId: string): AssociationStatus {
  const [data, setData] = useState<AssociationData>({ teams: [], associations: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!groupId) {
      setLoading(false);
      return () => undefined;
    }
    setLoading(true);
    setError(null);
    const unsubscribe = subscribeAssociations(
      groupId,
      (next) => {
        setData(next);
        setLoading(false);
      },
      (code) => {
        setError(code);
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [groupId]);

  const action = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T | null> => {
      try {
        const result = await operation();
        setError(null);
        return result;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'error');
        return null;
      }
    },
    [],
  );

  return {
    ...data,
    loading,
    error,
    action,
    createTeam: (input: Omit<Team, 'id'>) => action(() => createTeam(groupId, input)),
    updateTeam: (id: string, input: Partial<Omit<Team, 'id'>>) => action(() => updateTeam(groupId, id, input)),
    deleteTeam: (id: string) => action(() => deleteTeam(groupId, id)),
    createAssociation: (input: Omit<Association, 'id'>) => action(() => createAssociation(groupId, input)),
    updateAssociation: (id: string, input: Partial<Omit<Association, 'id'>>) =>
      action(() => updateAssociation(groupId, id, input)),
    deleteAssociation: (id: string) => action(() => deleteAssociation(groupId, id)),
  };
}