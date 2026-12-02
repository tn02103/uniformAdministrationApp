import "./UniformOffcanvasJestHelper";

import { AuthRole } from "@/lib/AuthRoles";
import { getAllByRole, getByLabelText, getByText, queryAllByRole, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockTypeList } from "../../../tests/_jestConfig/staticMockData";
import { UniformOffcanvas } from "./UniformOffcanvas";
import { mockUniform } from "./UniformOffcanvasJestHelper";
import * as modalProvider from '../modals/modalProvider';
import * as dalUniformItem from '@/dal/uniform/item/_index';
import * as toastify from 'react-toastify';
import * as uniformFetcher from '@/dataFetcher/uniform';
import { vi } from 'vitest';

describe('UniformOffcanvas', () => {
    const { useModal } = modalProvider;
    const { simpleWarningModal } = useModal()!;
    const { deleteUniformItem, updateUniformItem } = dalUniformItem;
    const { toast } = toastify;

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('should render correctly', () => {
        render(
            <div>
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            </div>
        );

        expect(screen.getByRole('dialog')).toMatchSnapshot();
    });

    it('should call onClose when close button is clicked', async () => {
        const onCloseMock = vi.fn();
        const { getByLabelText } = render(
            <UniformOffcanvas
                uniform={mockUniform}
                uniformType={mockTypeList[0]}
                onClose={onCloseMock}
                onSave={vi.fn()}
            />
        );

        const closeButton = getByLabelText('Close');
        await userEvent.click(closeButton);

        expect(onCloseMock).toHaveBeenCalledTimes(1);
    });

    it('should set editable if edit button is clicked', async () => {
        const user = userEvent.setup();
        const { getByRole } = render(
            <UniformOffcanvas
                uniform={mockUniform}
                uniformType={mockTypeList[0]}
                onClose={vi.fn()}
                onSave={vi.fn()}
            />
        );

        const editButton = getByRole('button', { name: /edit/i });
        await user.click(editButton);

        expect(editButton).toBeDisabled();
        expect(getByRole('button', { name: /delete/i })).toBeDisabled();
        expect(getByRole('button', { name: /save/i })).toBeEnabled();
        expect(getByRole('button', { name: /cancel/i })).toBeEnabled();

        expect(getByRole('switch', { name: 'common.status' })).toBeEnabled();
        expect(getByRole('combobox', { name: 'common.uniform.size' })).toBeEnabled();
        expect(getByRole('combobox', { name: 'common.uniform.generation.label' })).toBeEnabled();
        expect(getByRole('textbox', { name: /comment/i })).toBeEnabled();
    });

    it('should reset editable if cancel button is clicked', async () => {
        const user = userEvent.setup();
        const { getByRole, queryByRole } = render(
            <UniformOffcanvas
                uniform={mockUniform}
                uniformType={mockTypeList[0]}
                onClose={vi.fn()}
                onSave={vi.fn()}
            />
        );

        const editButton = getByRole('button', { name: /edit/i });
        await user.click(editButton);

        const cancelButton = getByRole('button', { name: /cancel/i });
        await user.click(cancelButton);

        expect(getByRole('button', { name: /edit/i })).toBeEnabled();
        expect(getByRole('button', { name: /delete/i })).toBeEnabled();

        expect(queryByRole('button', { name: /save/i })).toBeNull();
        expect(queryByRole('button', { name: /cancel/i })).toBeNull();
        expect(getByRole('textbox', { name: /comment/i })).toHaveAttribute('disabled');
    });
    it('should render owner row if issued', () => {
        render(
            <UniformOffcanvas
                uniform={mockUniform}
                uniformType={mockTypeList[0]}
                onClose={vi.fn()}
                onSave={vi.fn()}
            />
        );

        const ownerRow = screen.getByTestId('div_owner_row');
        expect(ownerRow).toBeInTheDocument();
        expect(getByText(ownerRow, 'John Doe')).toBeInTheDocument();
        expect(getByText(ownerRow, '01.10.2023')).toBeInTheDocument();

        expect(screen.queryByText(/common.storageUnit/i)).not.toBeInTheDocument();
    });

    it('should render storage unit row if in storage unit', () => {
        render(
            <UniformOffcanvas
                uniform={{ ...mockUniform, storageUnit: { id: 'storage1', name: 'Storage 1', description: "desc1", isReserve: false }, issuedEntries: [] }}
                uniformType={mockTypeList[0]}
                onClose={vi.fn()}
                onSave={vi.fn()}
            />
        );

        expect(screen.getByText(/common.storageUnit/i)).toBeInTheDocument();
        expect(screen.getByText('Storage 1')).toBeInTheDocument();
        expect(screen.getByText('desc1')).toBeInTheDocument();
        expect(screen.queryByTestId('div_owner_row')).not.toBeInTheDocument();
    });

    it('should render storage unit row if neither unit nor issued', () => {
        render(
            <UniformOffcanvas
                uniform={{ ...mockUniform, storageUnit: null, issuedEntries: [] }}
                uniformType={mockTypeList[0]}
                onClose={vi.fn()}
                onSave={vi.fn()}
            />
        );

        expect(screen.getByText(/common.storageUnit/i)).toBeInTheDocument();
        expect(screen.queryByTestId('div_owner_row')).not.toBeInTheDocument();
    });

    describe('history', () => {
        it('should render history', () => {
            render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            const list = screen.getByRole('list', { name: 'uniformOffcanvas.history.header' });
            expect(getAllByRole(list, 'listitem')).toHaveLength(2);

            const firstitem = getAllByRole(list, 'listitem')[0];
            expect(getByLabelText(firstitem, 'dateIssued')).toHaveTextContent('01.10.2023');
            expect(getByLabelText(firstitem, 'dateReturned')).toHaveTextContent('');
            expect(getByLabelText(firstitem, 'person')).toHaveTextContent('John Doe');
            expect(getByLabelText(firstitem, 'person')).not.toHaveTextContent('uniformOffcanvas.history.label.anonymizedCadet');

            const secondItem = getAllByRole(list, 'listitem')[1];
            expect(getByLabelText(secondItem, 'dateIssued')).toHaveTextContent('02.10.2023');
            expect(getByLabelText(secondItem, 'dateReturned')).toHaveTextContent('03.10.2023');
            expect(getByLabelText(secondItem, 'person')).toHaveTextContent('uniformOffcanvas.history.label.anonymizedCadet');
            expect(getByLabelText(secondItem, 'person')).not.toHaveTextContent('Jane Smith');
            expect(getByLabelText(secondItem, 'person')).toHaveAttribute('title', 'uniformOffcanvas.history.title.deleted');
        });

        it('should render empty history', () => {
            const { useUniformItemHistory } = uniformFetcher;
            vi.mocked(useUniformItemHistory).mockReturnValue({
                history: [],
                mutate: vi.fn(),
            });

            render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            const list = screen.getByRole('list', { name: 'uniformOffcanvas.history.header' });
            expect(queryAllByRole(list, 'listitem')).toHaveLength(0);
            expect(getByText(list, 'uniformOffcanvas.history.noEntries')).toBeInTheDocument();
        });
    });

    describe('dal-methods', () => {
        describe('updateUniformItem', () => {
            it('should update item', async () => {
                const user = userEvent.setup();
                const onSaveMock = vi.fn();
                const { getByRole } = render(
                    <UniformOffcanvas
                        uniform={mockUniform}
                        uniformType={mockTypeList[0]}
                        onClose={vi.fn()}
                        onSave={onSaveMock}
                    />
                );

                const editButton = getByRole('button', { name: /edit/i });
                await user.click(editButton);

                const saveButton = getByRole('button', { name: /save/i });
                await user.click(saveButton);

                expect(updateUniformItem).toHaveBeenCalledTimes(1);
                expect(updateUniformItem).toHaveBeenCalledWith({
                    id: mockUniform.id,
                    number: mockUniform.number,
                    generation: mockUniform.generation.id,
                    size: mockUniform.size.id,
                    comment: mockUniform.comment,
                    isReserve: mockUniform.isReserve,
                });
                expect(onSaveMock).toHaveBeenCalledTimes(1);

                expect(getByRole('button', { name: /edit/i })).toBeEnabled();
                expect(getByRole('button', { name: /delete/i })).toBeEnabled();
                expect(getByRole('textbox', { name: /comment/i })).toHaveAttribute('disabled');
            });
            it('should catch exception', async () => {
                const user = userEvent.setup();
                const onSaveMock = vi.fn();
                vi.mocked(updateUniformItem).mockRejectedValueOnce(new Error('Failed to save item'));

                const { getByRole } = render(
                    <UniformOffcanvas
                        uniform={mockUniform}
                        uniformType={mockTypeList[0]}
                        onClose={vi.fn()}
                        onSave={onSaveMock}
                    />
                );

                const editButton = getByRole('button', { name: /edit/i });
                await user.click(editButton);

                const saveButton = getByRole('button', { name: /save/i });
                await user.click(saveButton);

                expect(onSaveMock).toHaveBeenCalledTimes(0);
                expect(toast.error).toHaveBeenCalledTimes(1);
                expect(toast.error).toHaveBeenCalledWith('common.error.actions.save');

                expect(getByRole('button', { name: /edit/i })).toBeDisabled();
                expect(getByRole('button', { name: /delete/i })).toBeDisabled();
                expect(getByRole('button', { name: /save/i })).toBeInTheDocument();
                expect(getByRole('textbox', { name: /comment/i })).not.toHaveAttribute('disabled');
            });
        });

        describe('deleteUniformItem', () => {
            it('should delete item', async () => {
                const onCloseMock = vi.fn();
                const onSaveMock = vi.fn();

                const user = userEvent.setup();
                const { getByRole } = render(
                    <UniformOffcanvas
                        uniform={mockUniform}
                        uniformType={mockTypeList[0]}
                        onClose={onCloseMock}
                        onSave={onSaveMock}
                    />
                );

                const deleteButton = getByRole('button', { name: /delete/i });
                await user.click(deleteButton);

                expect(simpleWarningModal).toHaveBeenCalledTimes(1);
                expect(simpleWarningModal).toHaveBeenCalledWith(
                    expect.objectContaining({
                        header: 'uniformOffcanvas.deleteAction.header',
                        message: expect.anything(),
                        type: 'danger',
                        primaryOption: 'common.actions.delete',
                        primaryFunction: expect.any(Function),
                    })
                );
                expect(deleteUniformItem).toHaveBeenCalledTimes(0);

                expect(vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction).toBeDefined();
                await vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction!();

                expect(deleteUniformItem).toHaveBeenCalledTimes(1);
                expect(deleteUniformItem).toHaveBeenCalledWith(mockUniform.id);
                expect(onCloseMock).toHaveBeenCalledTimes(1);
                expect(onSaveMock).toHaveBeenCalledTimes(1);
                expect(toast.success).toHaveBeenCalledTimes(1);
                expect(toast.success).toHaveBeenCalledWith('uniformOffcanvas.deleteAction.success');
            });
            it('should catch exception', async () => {
                const onCloseMock = vi.fn();
                const onSaveMock = vi.fn();
                vi.mocked(deleteUniformItem).mockRejectedValueOnce(new Error('Failed to delete item'));

                const user = userEvent.setup();
                const { getByRole } = render(
                    <UniformOffcanvas
                        uniform={mockUniform}
                        uniformType={mockTypeList[0]}
                        onClose={onCloseMock}
                        onSave={onSaveMock}
                    />
                );

                const deleteButton = getByRole('button', { name: /delete/i });
                await user.click(deleteButton);
                expect(simpleWarningModal).toHaveBeenCalledTimes(1);

                await vi.mocked(simpleWarningModal).mock.calls[0][0].primaryFunction!();
                expect(deleteUniformItem).toHaveBeenCalledTimes(1);
                expect(deleteUniformItem).toHaveBeenCalledWith(mockUniform.id);
                expect(onCloseMock).toHaveBeenCalledTimes(0);
                expect(onSaveMock).toHaveBeenCalledTimes(0);
                expect(toast.error).toHaveBeenCalledTimes(1);
                expect(toast.error).toHaveBeenCalledWith('uniformOffcanvas.deleteAction.failed');
            });
        });
    });
    describe('authRoles', () => {
        afterEach(() => delete global.__ROLE__);

        it('should not render edit & delete button if userRole is user', () => {
            global.__ROLE__ = AuthRole.user;
            const { queryByRole } = render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            expect(queryByRole('button', { name: /edit/i })).toBeNull();
            expect(queryByRole('button', { name: /delete/i })).toBeNull();
        });
        it('should render edit & delete button if userRole is higher than user', () => {
            global.__ROLE__ = AuthRole.inspector;
            const { getByRole } = render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            expect(getByRole('button', { name: /edit/i })).toBeInTheDocument();
            expect(getByRole('button', { name: /delete/i })).toBeInTheDocument();
        });

        it('should not render deficiency and history Rows if userRole is user', () => {
            global.__ROLE__ = AuthRole.user;
            const { queryByRole } = render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            expect(queryByRole('list', { name: /deficiency/i })).toBeNull();
            expect(queryByRole('list', { name: /history/i })).toBeNull();
        });
        it('should render deficiency and history Rows if userRole is higher than user', () => {
            global.__ROLE__ = AuthRole.admin;
            const { getByRole } = render(
                <UniformOffcanvas
                    uniform={mockUniform}
                    uniformType={mockTypeList[0]}
                    onClose={vi.fn()}
                    onSave={vi.fn()}
                />
            );

            expect(getByRole('list', { name: /deficiency/i })).toBeInTheDocument();
            expect(getByRole('list', { name: /history/i })).toBeInTheDocument();
        });
    })
});
