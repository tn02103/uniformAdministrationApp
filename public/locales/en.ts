export default {
    common: {
        of: "from",
        comment: "Comment",
        description: "Description",
        details: "Details",
        storageUnit: "Storage unit",
        name: "Name",
        type: "Type",
        loading: "Loading",
        status: "State",
        dates: {
            "created": "Created on",
            "updated": "Last modified",
        },
        yes: "Yes",
        no: "No",
        active: {
            true: "Active",
            false: "Inactive"
        },
        actions: {
            cancel: "Cancel",
            save: "Save",
            edit: "Edit",
            create: "Create",
            addNew: "Add new",
            open: "Open",
            reactivate: "Reactivate",
            deactivate: "Deactivate",
            discard: "Discard",
            prevStep: "Back",
            nextStep: "Next",
            edit_item: "Edit {item}",
            issue_item: "Issue {item}",
            issue: "Issue",
            resolve: "Resolve",
            return: "Withdraw",
            replace: "Replace",
            rename: "Rename",
            restart: "Restart",
            remove: "Remove",
            finish: "Finish",
            changeIssued: "Change quantity & type",
            delete: "Delete",
            load: "Load",
            moveUp: "Move up",
            moveDown: "Move down",
            changePosition: "Change position",
            changePassword: "Change password",
            ok: "Understood",
            startInspection: "Start inspection",
        },
        cadet: {
            cadet: "Person",
            firstname: "First name",
            lastname: "Last name",
            status: "Status",
            statusValues: {
                ACTIVE: "Active",
                RESIGNING: "Resigning",
                RESIGNED: "Resigned",
                DELETED: "Deleted",
            },
            lastInspection: "Last inspection",
            notInspected: "Not yet inspected",
            uniformComplete: {
                true: "Uniform complete",
                false: "Uniform incomplete",
            },
            activeDeficiencies: "Active deficiencies",
            issueCertificate: "Issue certificate",
        },
        uniform: {
            "item#one": "Uniform part",
            "item#other": "Uniform parts",
            number: "Number",
            generation: {
                "label#one": "Generation",
                "label#other": "Generations",
                isReserve: "Spare",
            },
            size: "Size",
            size_other: "Sizes",
            sizelist: {
                label: "Size list",
                multiLabel: "Size lists",
            },
            owner: "Owner",
            state: {
                active: "Active",
                isReserve: "Spare"
            },
            type: {
                "type#one": "Uniform type",
                "type#other": "Uniform types",
                name: "Name",
                acronym: "Acronym",
                issuedDefault: "Qty. to be issued",
                usingGenerations: "Uses generations",
                usingSizes: "Uses sizes",
                defaultSizelist: "Standard size list"
            }
        },
        material: {
            material: "Material",
            type_one: "Type",
            type_other: "Types",
            issued: "issued",
            group_one: "Material group",
            group_other: "Material groups",
            groupname: "Group name",
            issuedDefault: "Issued by default",
            multitypeAllowed: "Multiple assignment allowed",
            amountIssued: "Amount issued",
            quantity: {
                actual: "Actual",
                actualQuantity: "Actual quantity",
                target: "Target",
                targetQuantity: "Target quantity",
                issued: "Issued"
            }
        },
        deficiency: {
            resolved: {
                true: "Resolved",
                false: "Unresolved",
            }
        },
        user: {
            active: {
                true: "Active",
                false: "Blocked",
            },
            authRole: {
                1: "User",
                2: "Inspector",
                3: "Material management",
                4: "Administrator",
            },
        },
        error: {
            pleaseSelect: "Please select",
            unknown: "There has been an unexpected Error",
            date: {
                invalid: "Please enter a valid date",
                minExcluded: "The date must be after {date}",
                "minExcluded#today": "The date must be after today",
                minIncluded: "The date must be on or after {date}",
                "minIncluded#today": "The date must be on or after today",
            },
            number: {
                required: "Please enter a number",
                pattern: "Please enter a valid number",
                patternPositiv: "Please enter a valid positive number",
                positiv: "The number needs to be positive",
                max: "The number must not be higher than {value}",
                maxLength: "Only {value} digit numbers are allowed",
                min: "The number must be greater than {value}",
            },
            amount: {
                required: "Please enter a quantity",
                max: "The quantity must not exceed {value}",
                notNegative: "The quantity must be a positive value"
            },
            string: {
                required: "Please fill in",
                maxLength: "A maximum of {value} characters are allowed",
                lengthRequired: "A length of {value} is required",
                noSpecialChars: "No special characters may be used",
                commentValidation: "Not all characters you have used are allowed",
                descriptionPattern: "Only the special Chars -_ are allowed",
            },
            actions: {
                changeSortorder: "An unknown error occurred while changing the order.",
                create: "An unknown error occurred while creating",
                delete: "An unknown error occurred while deleting",
                save: "An unknown error occurred while saving",
            },
            uniform: {
                number: {
                    required: "Please enter the uniform number",
                    maxLength: "The number can be a maximum of 7 characters long",
                    min: "The number must be greater than 0",
                },
                acronym: {
                    pattern: "The acronym may not contain special characters or numbers",
                    length: "The acronym must be 2 characters long",
                },
            },
            user: {
                username: {
                    pattern: "The username may not contain special or blank characters",
                    duplicate: "The username is already used by a different user",
                },
            },
            custom: {
                nameDuplication: {
                    storageUnit: "The Name is already used by another Storage Unit",
                },
                material: {
                    typename: {
                        duplication: "The Name is already used by another Material in this Group",
                    },
                    groupname: {
                        duplication: "Another Group with this name already exists",
                    },
                },
                uniform: {
                    type: {
                        nameDuplication: "A type with this name already exists",
                        acronymDuplication: "The acronym is already used by the type {name}",
                    },
                    generation: {
                        nameDuplication: "For this type of Uniform a generation with the name already exists",
                    }
                },
                inspection: {
                    nameDuplication: "An inspection with this name already exists",
                    dateDuplication: "An inspection on this day already exists",
                },
                redirects: {
                    code: {
                        duplication: "The code is already used by another redirect of this or another association",
                    },
                },
            },
        },
        success: {
            changeSortorder: "The order was changed successfully",
        },
    },
    autocomplete: {
        noOptions: "No options found",
        loading: "Loading options",
        optionLimit: "Only the first {count} options are displayed",
    },
    expandableArea: {
        showMore: "Show more",
        showLess: "Show less",
    },
    login: {
        header: "Login",
        label: {
            assosiation: "Association",
            username: "Username",
            password: "Password",
            login: "Login"
        },
        error: {
            unknown: "The login attempt failed, please try again.",
            failed: "Username or password are invalid"
        },
    },
    notFound: {
        pageHeader: "Page not found",
        header: "Page not found",
        message: "This route does not exists",
    },
    generalOverview: {
        header: "Staff",
        openCadet: "Open staff overview",
        issueCertificate: "Issue certificate",
    },
    cadetDetailPage: {
        delete: {
            error: "The person could not be deleted",
            header: "Delete person",
            message: "Are you sure you want to permanently delete the person {firstname} {lastname}?",
        },
        header: {
            uniformTable: "Uniform parts",
            cadetTable: "Staff data",
            materialTable: "Materials",
        },
        inspection: {
            "header.noInspection": "Deficiencies",
            "header.inspection": "Uniform inspection",
            "header.inspecting": "Inspecting VK",
            "label.oldDeficiencies": "Old deficiencies",
            "label.newDeficiencies": "New deficiencies",
            "label.otherMaterials": "Other materials",
            "label.amountUnresolved#other": "- {count} unresolved",
            "label.amountUnresolved#zero": "- All resolved",
            "label.noDeficiencies": "No deficiencies present",
            "tooltip.inspected": "Cadets inspected:\nUpdate cadet inspection",
            "tooltip.notInspected": "Cadets uninspected:\nStart cadet inspection",
            "message.saved": "Inspection successfully saved",
            "message.deficiencyUpdated": "Deficiency successfully updated",
            "message.deficiencyCreated": "Deficiency successfully created",
            "message.deficiencyResolved": "Deficiency successfully resolved",
            "button.newDeficiency": "New Deficiency",
            "error.startInspection": "An error occurred while starting the inspection for this person. Please reload the page and try again."
        },
        returnUniform: {
            error: "An error occurred while withdrawing the uniform part. Please try again",
        },
        memberExit: {
            dropdownLabel: "Club exit",
            modal: {
                header: "Club exit",
                step1: {
                    header: "Confirm returned equipment",
                    uniformItems: "Uniform items",
                    materialItems: "Materials",
                },
                step2: {
                    header: "Exit process",
                    templateLabel: "Template",
                    notesLabel: "Notes",
                },
                actions: {
                    next: "Next",
                    back: "Back",
                    save: "Save",
                    startProcess: "Start process",
                    saveFinished: "Save as completed",
                },
                success: "Club exit process successfully started",
                successFinished: "Club exit process successfully completed",
                successDirect: "Club exit successfully saved",
                error: "An error occurred while saving the club exit",
            },
            directReturn: {
                header: "Club exit",
                message: "Do you want to confirm the club exit of {firstname} {lastname}?",
                confirm: "Confirm",
                error: "An error occurred while saving the club exit",
            },
        },
        issueMaterial: {
            header: "Issue {group}",
            error: ""
        },
        "defaultIssuedWarning#one": "{count} piece should be issued",
        'defaultIssuedWarning#other': "There should be {count} pieces issued",
        multitypeWarning: "Only 1 type of this material should be issued",
        "issueModal": {
            "input.label": "select uniform item",
            "alert.owner.1": "Already issued to the cadet ",
            "alert.owner.2": ". Do you want to change the owner?",
            "alert.noItemFound": "There is no uniform part with the number {number}. Do you want to create it?",
            "alert.itemAlreadyOwned": "The selected uniform part is already issued to this person.",
            "alert.storageUnit": "The selected uniform part is assigned to the storage unit {unit}.",
            "alert.isReserve": "The selected uniform part is marked as a spare.",
            "alert.deficiency.header": "Active Deficiencies",
            "alert.deficiency.item": "{typeName}: {comment}",
            "button.changeOwner": "Change owner",
            "button.replace": "Replace",
            "button.issue": "Issue",
            "button.create": "Create uniform part",
            "error.invalidNumber": "The entered number is invalid",
            "error.issueFailed": "The uniform part could not be issued. Please try again later.",
            "header.add": "Issue {type}",
            "header.replace": "Replace {type}-{number}",
            "option.isReserve": "Spare",
            "option.owner": "Owner: ",
            "option.storageUnit": "Storage unit: ",
        },
        extendedInformation: {
            header: "Extended Information",
            tabs: {
                inspectionHistory: "Inspection History",
            },
            inspectionHistory: {
                columns: {
                    date: "Date",
                    attendanceState: "Attendance",
                    uniformComplete: "Uniform Complete",
                    unresolved: "Unresolved",
                    resolved: "Resolved",
                    newlyCreated: "New",
                },
                attendanceState: {
                    inspected: "Inspected",
                    excused: "Excused",
                    resigning: "Resigning",
                    resigned: "Resigned",
                    missing: "Missing",
                },
                empty: "No inspections found",
                loading: "Loading...",
                uniformComplete: {
                    yes: "✓",
                    no: "✗",
                },
            },
        },
    },
    storageUnit: {
        error: {
            "addUT": "The uniform item could not be added. Please try again later.",
            "removeUT": "The uniform item could not be removed. Please try again later.",
            "nameDuplication": "The name is already used by another storage unit",
        },
        label: {
            "addUT": "Add uniform item(s)",
            "details.name": "Name",
            "details.capacity": "Capacity",
            "details.description": "Description",
            "details.forReserves": "For spares",
            "details.forReservesText": "Uniform items are marked as a spare",
            "details.uniformCount": "Amount of uniform items",
            "editName": "Rename storage unit",
            "header.uniformlist": "Uniform item(s)",
            "header.create": "Create storage unit",
            "header.page": "Storate unit administration",
        },
        warning: {
            "capacity.header": "Storage unit full",
            "capacity.message": "The unit is already full. Are you sure you want to add another uniform item?",
            "close.header": 'Discard changes',
            "close.message": 'Do you want to discard your changes?',
            "delete.header": "Delete storage unit",
            "delete.message": "Should the storage unit {name} really be deleted? This action cannot be undone.",
        },
        tooltips: {
            "utOptions.owner": "Owner: ",
            "utOptions.storageUnit": "Storage unit: ",
            "utOptions.isReserve": "Spare",
        }
    },
    uniformList: {
        filter: "Filter",
        other: "other filters",
        issued: "issued",
        notIssued: "not issued",
        inStorageUnit: "in a storage unit",
        selectAll: "Select all",
        error: {
            activ: "At least one option must be selected from Active and Passive!",
            owner: "At least one option must be selected from with and without user!",
        },
        search: {
            invalid: "Search input invalid",
            label: "Search",
        },
        'numberOfEntries#one': "{count} entry",
        'numberOfEntries#zero': "No entries",
        'numberOfEntries#other': "{count} entries",
        noData: "No data loaded",
        header: "Uniform parts",
    },
    uniformOffcanvas: {
        deleteAction: {
            header: "Delete {type} {number}",
            "message.one": "Should the uniform part {type} {number} really be deleted?",
            "message.two": "This action cannot be undone.",
            "success": "The uniform part was successfully deleted.",
            "failed": "The uniform part could not be deleted.",
        },
        deficiency: {
            header: "Deficiencies",
            includeResolved: "Show resolved deficiencies",
            cardLabel: "Deficiency {index}",
            createCardLabel: "Create new deficiency",
            "label.actions": "Actions for deficiency {index}",
            "label.comment": "Comment",
            "label.deficiencyType": "Type of deficiency",
            "label.date.created": "Created on:",
            "label.date.resolved": "Resolved on:",
            "label.date.updated": "Last updated on:",
            "label.user.created": "Created by:",
            "label.user.resolved": "Resolved by:",
            "label.user.updated": "Last updated by:",
            "noDeficiencies": "No deficiencies present",
        },
        history: {
            "header": "History",
            "label.dateIssued": "Issued on",
            "label.dateReturned": "Returned on",
            "label.cadet": "Person",
            "label.deletedCadet": "Deleted person",
            "title.deleted": "Personal data has been removed",
            "noEntries": "No entries",
        },
        storageUnit: {
            "label.button.remove": "Remove from storage unit",
            "label.button.add": "Add to storage unit",
            "label.button.switch": "Switch storage unit",
            "label.notAssigned": "not assigned",
            "label.add": "Add to storage unit",
            "placeholder.add": "Select storage unit",
            "error.add": "The uniform item could not be added to the storage unit. Please try again later.",
            "error.remove": "The uniform item could not be removed from the storage unit. Please try again later.",
        },
        owner: {
            label: "Owner",
            issuedTo: "Issued to",
            issuedDate: "Issued since",
        }
    },
    createUniform: {
        pagination: {
            known: "Known numbers",
            generate: "Generate numbers",
        },
        header: {
            page: "Create new uniform items",
            configurator: "Configuration",
            numberInput: "Enter numbers",
            itemAmounts: "Number of uniform parts",
            revalidteNumbers: "Check numbers",
        },
        label: {
            add: "Add",
            amount: "Amount",
            numberStart: "Numbers (from)",
            until: "Until",
            continuous: "Continuous numbers",
            continuousTooltip: {
                line1: "For continuous numbers, consecutive numbers are searched for each size.",
                line2: "There can still be gaps between the sizes.",
            },
        },
        create: {
            "label": "Create {count}",
            "success#one": "One uniform part was successfully created.",
            "success#other": "{count} uniform parts were successfully created.",
            "failed#one": "The uniform part could not be created.",
            "failed#other": "The uniform parts could not be created.",
        },
        errors: {
            "endBiggerStart": "The start number must be smaller than or equal to the end number.",
            "maxItems": "No more than 99 uniform parts can be created at the same time.",
            "minNumber": "At least one number must be generated.",
            "inUse": "The number is already assigned.",
        }
    },
    sidebar: {
        logout: "Logout",
        changeLanguage: "Change language",
        "message.inspection.start": "The inspection was successfully started",
        "message.inspection.startError": "The inspection could not be started. Please try again later.",
        "message.inspection.stop": "The inspection was successfully stopped",
        "message.inspection.stopError": "The inspection could not be stopped. Please try again later.",
        labels: {
            "stopInspection.header": "stop inspection",
            "stopInspection.elementLabel": "Enter finishing time",
            "activeInspection.open": "Inspected: {controlled} / {total}",
            "activeInspection.collapsed": "{controlled} / {total}"
        },
        links: {
            members: {
                group: "Members",
                overview: "Overview",
                create: "Create",
                resignation: "Resignations"
            },
            uniform: {
                group: "Uniform",
                overview: "Overview",
                create: "Create",
                storage: "Storage"
            },
            inspection: {
                group: "Inspection",
                start: "Start",
                stop: "Stop",
                unfinished: "Finish old inspection",
                inspection: "Administration",
                deficiencyType: "Deficiency types",
            },
            admin: {
                group: "Administration",
                uniform: "Uniform",
                uniformSizes: "Sizes",
                material: "Materials",
                user: "Users",
                orgSettings: "Settings",
            },
            dashboard: "Dashboard",
            redirects: "Redirects",
        },
    },
    redirects: {
        title: "Redirects",
        code: "Code",
        target: "Target",
        targetPlaceholder: "https://www.test.com",
        active: "Status",
        "activeLabel.true": "Active",
        "activeLabel.false": "Inactive",
        sourceUrl: "Source URL",
    },
    admin: {
        uniform: {
            header: "Uniform administration",
            changeSizelistWarning: "When changing the selected size list, the size information of uniform parts of this generation may be lost.",
            type: {
                deleteModal: {
                    header: "Delete uniform type \"{type}\"",
                    message: {
                        part1: "Should the uniform type \"{type}\" really be deleted?",
                        part2: "All ",
                        'part3#one': "{count} uniform part",
                        'part3#other': "{count} uniform parts",
                        part4: " of this type will be deleted.",
                    },
                    confirmationText: "Uniform type-{type}",
                }
            },
            generationList: {
                "header.create": "create new generation",
                deleteModal: {
                    header: "Delete generation \"{generation}\"",
                    message: {
                        part1: "Are you sure you want to delete this generation?",
                        part2: "This action is permanent and cannot be reversed. ",
                        part3: "All uniform parts assigned to this generation will remain.",
                    },
                    confirmationText: "Generation-{generation}",
                },
                updateModal: {
                    changeSizeHeader: "Change size list",
                    changeSizeMessage: "When changing the selected size list, the size information of uniform parts of this generation may be lost",
                    nameDuplicationError: "A generation with this name already exists",
                }
            },
            size: {
                header: "Sizes",
                changePositionModal: {
                    header: "Change position for \"{size}\"",
                    label: "Position",
                },
                createModal: {
                    header: "Create new size",
                    label: "Size",
                    nameDuplicationError: "This size already exists",
                },
                deleteModal: {
                    header: "Delete size \"{size}\"",
                    message: "Should the size really be deleted. This action is not reversible."
                },
            },
            sizelist: {
                nameDuplicationError: "A size list with this name already exists",
                otherSizes: "other sizes",
                selectedSizes: "selected sizes",
                createModal: {
                    header: "create new size list",
                },
                renameModal: {
                    header: "Rename size list",
                },
                deleteWarning: {
                    header: "Delete size list \"{name}\"",
                    message: {
                        line1: "Are you sure you want to delete the size list?",
                        line2: "This action is not reversible",
                    },
                },
                deleteFailure: {
                    header: "The size list cannot be deleted",
                    message: "The size list cannot be deleted as it is still being used by the {entity} {name}."
                }
            },
        },
        material: {
            header: {
                page: "Material Configuration",
                groupList: "Material Groups",
                editMaterial: "Edit Material \"{group}-{type}\"",
                createMaterial: "Create new \"{group}\"",
            },
            delete: {
                group: {
                    header: "Delete Material Group \"{group}\"",
                    message: "Should the Material Group \"{group}\" really be deleted? All information related to this Material Group will be lost!",
                    confirmationText: "MaterialGroup_{group}",
                },
                material: {
                    header: "Delete Material \"{group} - {type}\"",
                    message: "Should the Material Type \"{type}\" of the Group \"{group}\" really be deleted? All data associated with the Material Type will be irretrievably lost",
                    confirmationText: "Material_{group}-{type}",
                },
            },
            error: {
                missingTypes: "No type is available for the Material Group {group}! At least one type is required for each group!",
                createGroup: "Creating the Material Group has failed",
                groupNameDuplicate: "The group name is already taken",
                materialNameDuplicate: "The name is already used by another material of the group",
                maxIssuedDefault: "The amount of default issued materials must not be greater than {value}",
            },
        },
        user: {
            header: {
                page: "User overview",
                username: "Username",
                name: "Name",
                role: "Role",
                status: "State",
            },
            deleteWarning: {
                header: "Delete user {user}",
                message: "Are you sure the user should be deleted",
            },
            error: {
                changePassword: "Saving of the password failed",
            },
            saved: "User updated successfully",
            created: "User created successfully",
        },
        deficiency: {
            disabled: "disabled on: ",
            header: {
                page: "deficiency types",
                name: "name",
                dependent: "depends on",
                relation: "relates to",
                active: "active",
                resolved: "resolved",
            },
            info: {
                dependent: "Indicates what the defect directly depends on. For example, in the case of uniform parts, the defect always remains with the uniform part, even if the owner changes.",
                relation: "Indicates whether a person’s defect indirectly relates to another entity. For example, in the case of the type 'Item too small' the defect would depend on the person but indirectly relate to a uniform part."
            },
            errors: {
                deactivate: "The type could not be deactivated. Please reload the page and try again.",
                delete: "Deleting the type failed. Please try again after a reload.",
                reactivate: "The type could not be reactivated. Please reload the page and try again.",
            },
            entity: {
                cadet: "person",
                uniform: "uniform",
                material: "material",
            },
            delete: {
                header: "Delete type {type}",
                'message#zero': "Should the type really be deleted? This action cannot be undone.",
                'message#one': "Should the type really be deleted? The one existing deficiency will also be deleted. This action cannot be undone.",
                'message#other': "Should the type really be deleted? All {count} existing deficiencies will also be deleted. This action cannot be undone.",
            },
        },
        settings: {
            header: "Settings",
            anonymization: {
                header: "Anonymisation Policy",
                resignationProcessEnabled: "Resignation process enabled",
                anonymizationMode: "Anonymisation mode",
                anonymizationDelayDays: "Delay in days",
                modes: {
                    MANUAL: "Manual",
                    AFTER_DAYS: "After days",
                    IMMEDIATELY: "Immediately",
                },
                success: "Settings saved successfully",
                error: "An error occurred while saving",
                explanation: {
                    toggle: "What does anonymisation mean?",
                    description: "Anonymisation permanently removes a cadet's personal data: first and last name are overwritten and the comment is deleted. Afterwards the cadet is no longer shown. Issued uniform items, materials and inspections are kept without any personal reference, so that stock and statistics stay correct.",
                    deletionNote: "Deleting a cadet is exactly this anonymisation. There is no separate delete function.",
                    modesIntro: "The anonymisation mode defines when a cadet is anonymised after the resignation has been completed:",
                    modes: {
                        MANUAL: "Manual: an admin anonymises the cadet themselves.",
                        AFTER_DAYS: "After days: the cadet is anonymised automatically after the configured number of days.",
                        IMMEDIATELY: "Immediately: the cadet is anonymised right after the resignation has been completed.",
                    },
                },
            },
            resignationProcess: {
                header: "Resignation",
                addTemplate: "Add template",
                templateName: "Template name",
                defaultProcess: "Default process",
                noTemplates: "No templates available",
                addChecklistItem: "Add checklist item",
                addItemLabel: "Add Item",
                checklistItemLabel: "Label",
                noChecklistItems: "No checklist items available",
                create: {
                    success: "Template created successfully",
                    error: "An error occurred while creating the template",
                },
                update: {
                    success: "Template updated successfully",
                    error: "An error occurred while updating the template",
                },
                delete: {
                    header: 'Delete template "{name}"',
                    message: "Should the template really be deleted? Existing resignation processes remain unchanged. This action cannot be undone.",
                    activeProcessError: "The template cannot be deleted because there are active resignation processes.",
                    error: "An error occurred while deleting",
                },
                checklist: {
                    create: {
                        success: "Checklist item created successfully",
                        error: "An error occurred while creating the checklist item",
                    },
                    update: {
                        error: "An error occurred while updating the checklist item",
                    },
                    delete: {
                        header: 'Delete checklist item "{label}"',
                        message: "Should the checklist item really be deleted? It is only removed from the template, existing resignation processes remain unchanged.",
                        error: "An error occurred while deleting the checklist item",
                    },
                    sortOrder: {
                        error: "An error occurred while changing the order",
                    },
                },
            },
        },
        dashboard: {
            "header.page": "Dashboard",
            "header.uniformCounts": "Uniform Item Counts",
            "header.uniformCountsByType": "Distribution by Type",
            "header.uniformCountsBySize": "Distribution by Size for {type}",
            "label.selectedType": "Selected type:",
            "label.exporting": "Exporting...",
            "label.export.uniformOverview": "Export Uniform Overview",
            charts: {
                available: {
                    short: "Available",
                    long: "Available (Active, Not Issued)"
                },
                issued: {
                    short: "Issued",
                    long: "Issued (Active, Currently Issued)"
                },
                reserves: {
                    short: "Reserves",
                    long: "Reserves (Inactive, Not Issued)"
                },
                issuedReserves: {
                    short: "Issued Reserves",
                    long: "Issued Reserves (Inactive, Currently Issued)"
                },
                missing: {
                    short: "Missing",
                    long: "Missing (Should be Issued)"
                },
                count: "Count",
                total: "Total"
            }
        }
    },
    inspection: {
        header: {
            planned: 'planned inspections',
        },
        closed: {
            title: 'Completed Inspections',
            columns: {
                name: 'Name',
                date: 'Date',
                duration: 'Duration',
                activeCadets: 'Active Cadets',
                cadetsInspected: 'Inspected',
                deregisteredCadets: 'Deregistered',
                resignedCadets: 'Resignations',
                missingCadets: 'Missing',
                uniformComplete: 'Uniform Complete %',
            },
            actions: {
                showReport: 'Show Report',
                downloadXlsx: 'Download XLSX',
            },
            report: {
                title: 'Inspection Report',
                cadetList: 'Cadet List',
                attendance: 'Attendance',
                uniform: 'Uniform',
                uniformState: {
                    complete: 'Complete',
                    incomplete: 'Incomplete',
                    returned: 'Returned',
                },
                filter: {
                    label: 'Filter by attendance',
                    all: 'All',
                },
                overview: {
                    members: 'Active members',
                    cadetsInspected: 'Inspected',
                    deregisteredCadets: 'Deregistered',
                    missingCadets: 'Missing',
                    missingTwiceCadets: 'of these at least 2 times in a row',
                    missingThreeTimesCadets: 'of these at least 3 times in a row',
                    missingFourTimesCadets: 'of these at least 4 times in a row',
                    uniform: 'Issued uniform',
                    incompleteUniformCadets: 'Members with not enough uniform items',
                    reserveItemsIssued: 'Reserve items issued',
                    resignations: 'Resignations',
                    resignationsOpenBefore: 'Open before the inspection day',
                    resignationsStarted: 'Started on the inspection day',
                    resignationsFinished: 'Finished on the inspection day',
                    resignationsActive: 'Open after the inspection day',
                    resignationsWithOpenItems: 'of these with items still issued',
                    resignationsAllReturned: 'of these with everything returned',
                    deficiencies: 'Deficiencies',
                    newDeficiencies: 'Created',
                    resolvedDeficiencies: 'Resolved',
                    activeDeficiencies: 'Open',
                    activeCadetDeficiencies: 'of these member deficiencies',
                    activeUniformDeficiencies: 'of these uniform deficiencies',
                    cadetsWithOpenDeficiencies: 'Members with open deficiencies',
                },
                attendanceStatus: {
                    inspected: 'Inspected',
                    excused: 'Excused',
                    resigning: 'Resigning',
                    resigned: 'Resigned',
                    missing: 'Missing',
                },
            },
        },
        planned: {
            deregistration: {
                header: "Deregistrations {name}",
                "label.person": "person",
                "label.date": "Date",
                "label.remove": "Remove deregistration",
                "label.add": "deregister person",
            },
            delete: {
                header: "Delete inspection",
                message: "Should the inspection \"{name}\" really be deleted? This action cannot be undone.",
                primary: "delete",
            },
            badge: {
                new: "new",
                planned: "planned",
                active: "active",
                finished: "finished",
                unfinished: "unfinished",
                expired: "expired",
            },
            label: {
                deregistrations: 'Deregistrations',
                onDay: "on the {day}",
                finishInspection: 'finish inspection',
                time: {
                    finished: 'finishing Time:',
                },
                state: 'State',
                date: 'Date',
                name: 'Name',
                noInspections: 'No inspections planned',
            },
            errors: {
                deregistration: "The person {firstname} {lastname} could not be deregistered from the inspection. Please reload the page and try again.",
                register: "The deregistration of the person {firstname} {lastname} could not be undone. Please reload the page and try again.",
                start: "The inspection could not be started",
                nameDuplication: "The name is already used by another inspection",
                endBeforStart: "The end time must be after the start time by {startTime}",
                unfinished: {
                    header: "Old inspection active",
                    message: "There is still an old uniform inspection active. Please finish the old inspection before starting a new one!"
                },
            },
        },
    },
    pageTitles: {
        "login": "Login - Uniformadmin",
        "home": "Home - Uniformadmin",
        "personnel": "Personnel - Uniformadmin",
        "cadet.new": "Create person - Uniformadmin",
        "cadet.person": "{firstname} {lastname} - personnel - Uniformadmin",
        "uniform.new": "Create uniform parts - Uniformadmin",
        "uniform.list": "{type} - uniform parts - Uniformadmin",
        "uniform.list.notProvided": "Uniform parts - Uniformadmin",
        "inspection": "Inspections - Uniformadmin",
        "admin.user": "User administration - Uniformadmin",
        "admin.uniform": "Uniform configuration - Uniformadmin",
        "admin.uniform.size": "Uniform size configuration - Uniformadmin",
        "admin.material": "material configuration - Uniformadmin",
        "admin.deficiency": "deficiency configuration - Uniformadmin",
        "admin.settings": "Settings - Uniformadmin"
    },
    modals: {
        ariaLabel: {
            message: "Message",
            danger: "Danger message",
            warning: "Warning message",
            error: "Error message",
        },
        messageModal: {
            uniform: {
                return: {
                    header: "Withdraw uniform part",
                    message: "Are you sure you want to withdraw the uniform part {type} {number}?"
                },
            },
        },
        dangerConfirmation: {
            confirmation: {
                label: "To confirm the action, please enter the following text:",
                error: {
                    required: "Please enter the text for confirmation",
                    pattern: "The text does not match"
                },
            },
        },
        changePassword: {
            header: {
                change: "Change password of {user}",
                create: "Input password for new user",
            },
            requirement: {
                message: "The password must meet the following requirements:",
                1: "at least 8 characters",
                2: "upper and lower case characters",
                3: "at least one number",
            },
            label: {
                password: "Password",
                confirmation: "Repeat password",
            },
            error: {
                password: {
                    required: "Please enter a password",
                    minLength: "The password must be at least 8 characters long",
                    pattern: "The password does not meet all requirements",
                },
                confirmation: {
                    required: "Please confirm the password",
                    invalid: "The passwords do not match",
                },
            },
            save: "Save",
        },
        changeLanguage: {
            header: "Switch language",
            label: "language",
            options: {
                de: "German",
                en: "English",
            },
            cancel: "cancel",
            change: "change",
        },
    },
    resignation: {
        managementOverview: {
            header: "Club exits",
            headerActive: "Active exit processes",
            headerFinished: "Completed exit processes",
            noDataActive: "There are currently no members in an exit process.",
            noDataFinished: "There are no resigned members. Deleted members are not listed here.",
            tableheaders: {
                startDate: "Start date",
                cadet: "Member",
                template: "Template",
                hasProcess: "Has process",
                todos: "Checklist items",
                uniformAndMaterialReturned: "Uniform/ Material returned",
                exitDate: "Exit date",
                exitStartDate: "Exit start date",
                expectedAnonymization: "Expected deletion",
            },
            finished: {
                header: "Completed exit processes",
            },
            delete: {
                header: "Delete {cadet}",
                message: "All personal data of {cadet} (first name, last name, comment and resignation notes) will be removed permanently. The uniform and material history, deficiencies and inspections are kept without any personal reference.",
                success: "{cadet} has been deleted",
                error: "The person could not be deleted",
            },
            offcanvas: {
                header: "Club exit of {cadet}",
                processDetails: {
                    header: "Process details",
                    status: "Status",
                    completed: "Completed",
                    inProgress: "In progress",
                    todos: "Checklist items",
                    uniformReturned: "Uniform returned",
                    materialReturned: "Material returned",
                    template: "Template",
                    startedAt: "Started at",
                    finishedAt: "Finished at",
                    lastUpdatedAt: "Last updated at",
                    comment: "Comments",
                },
                todos: {
                    header: "Checklist items",
                },
                missingReturns: {
                    header: "Not returned",
                    uniform: "Uniform parts",
                    uniformComplete: "Uniform parts fully returned",
                    material: "Materials",
                    materialComplete: "Materials fully returned",
                },
                completeProcess: "Complete club exit",
                cancelProcess: {
                    button: "Cancel exit process",
                    header: "Cancel exit process of {cadet}",
                    message: "The exit process will be cancelled and {cadet} will be active again.",
                    processDeleted: "The process is deleted with all its checklist items and comments. A new process can be started later.",
                    returnsKept: "Uniform parts and materials that were already returned stay returned and have to be issued again if needed.",
                    confirm: "Cancel process",
                    back: "Back",
                    success: "The exit process of {cadet} has been cancelled",
                },
                errors: {
                    toggleTask: "An error occurred while changing the checklist item",
                    completeProcess: "An error occurred while completing the exit process",
                    cancelProcess: "An error occurred while cancelling the exit process",
                    withdrawMaterial: "An error occurred while withdrawing the material",
                    withdrawUniform: "An error occurred while withdrawing the uniform",
                }
            },
        },
    },
} as const;
