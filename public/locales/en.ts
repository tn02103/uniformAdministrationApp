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
            close: "Close",
            reset: "Reset",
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
                emailValidation: "Please enter a valid email address",
                maxLength: "A maximum of {value} characters are allowed",
                lengthRequired: "A length of {value} is required",
                noSpecialChars: "No special characters may be used",
                commentValidation: "Not all characters you have used are allowed",
                descriptionPattern: "Only the special Chars -_ are allowed",
                numeric: "Only numbers are allowed",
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
                    duplication: "The username is already used by a different user",
                },
                email: {
                    duplication: "The email address is already used by a different user",
                },
                name: {
                    pattern: "The name may not contain special characters or numbers",
                }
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
                auth: {
                    "2fa": {
                        appNameNotUnique: "The name is already used by one of your other 2FA apps",
                        appNotFound: "This TOTP app was not found. Please add it again.",
                        appAlreadyVerified: "This TOTP app is already verified.",
                        verificationExpired: "The setup has expired. Please add the TOTP app again.",
                        codeInvalid: "The code is incorrect.",
                    },
                    invalidCurrentPassword: "The current password is incorrect.",
                    stepUp: {
                        totpInvalid: "The code is wrong or was already used.",
                        passwordInvalid: "The password is incorrect.",
                        tooManyRequests: "Too many attempts. Please try again in 15 minutes.",
                    },
                    password: {
                        mismatch: "The passwords do not match",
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
            organisation: "Association",
            identifier: "Email or Username",
            username: "Username",
            password: "Password",
            twoFactorCode: "2FA Code",
            login: "Login",
            forgotPassword: "Forgot password?",
            mfaMethod: "Second factor",
            mfaMethodEmail: "Code by email",
            mfaMethodTotp: "Authenticator app: {name}",
            resendCode: "Send a new code",
            backToLogin: "Back to login",
        },
        info: {
            emailCodeSent: "We have sent a code to your email address. It is valid for 10 minutes.",
            totpCode: "Enter the code from your authenticator app.",
            codeResent: "A new code has been sent.",
        },
        error: {
            unknown: "The login attempt failed, please try again.",
            failed: "Username or password are invalid",
            wrongCode: "The code is invalid.",
            challengeClosed: "Your login has expired or was cancelled. Please log in again.",
            userBlocked: "The user is blocked. Please contact an administrator.",
            tooManyRequests: "Too many failed login attempts. Please try again later.",
        },
    },
    forgotPassword: {
        header: "Reset your password",
        label: {
            organisation: "Association",
            email: "Email address",
            submit: "Send reset link",
        },
        success: "If an account with that email exists, a reset link has been sent.",
        error: {
            unknown: "An error occurred. Please try again.",
            tooManyRequests: "Too many attempts. Please try again later.",
        },
    },
    forcedPasswordChange: {
        header: "Password change required",
        description: "You must change your password before you can continue.",
        label: {
            submit: "Change password",
        },
        success: "Password changed successfully.",
        error: {
            unknown: "An error occurred. Please try again.",
            tooManyRequests: "Too many attempts. Please try again later.",
        },
    },
    resetPassword: {
        header: "Set a new password",
        label: {
            newPassword: "New password",
            confirmPassword: "Confirm password",
            submit: "Reset password",
            login: "Go to login",
            requestNewLink: "Request a new reset link",
        },
        success: "Password reset successfully. You can now log in.",
        error: {
            tokenInvalid: "This reset link is invalid, has expired or has already been used.",
            passwordMismatch: "Passwords do not match.",
            unknown: "An error occurred. Please try again.",
            tooManyRequests: "Too many attempts. Please try again later.",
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
        logoutFailed: "The logout failed. Please try again.",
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
            profile: "Profile"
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
            },
            label: {
                email: "Email",
                username: "Username",
                name: "Name",
                role: "Role",
                status: "State",
                password: "Password",
                activeStatus: "Active",
            },
            role: {
                selfChange: {
                    disabled: "You cannot change your own role. Ask another admin to do this.",
                },
            },
            actions: {
                resetPassword: "Reset password",
                resetPasswordConfirm: "Generate a temporary password for {user}? All active sessions will be terminated.",
                logoutEverywhere: "Log out on all devices",
                "logoutEverywhere.ownUser": "Use \"Log out from all other devices\" on your profile page",
                logoutEverywhereConfirm: "Log {user} out on all devices? All active sessions of this user will be ended.",
                delete: "Delete user {user}",
                deleteWarning: {
                    header: "Delete user {user}",
                    message: "Are you sure the user should be deleted",
                },
            },
            success: {
                deleted: "User deleted successfully",
                passwordReset: "Temporary password generated",
                loggedOutEverywhere: "User logged out on all devices",
                saved: "User updated successfully",
            },
            error: {
                passwordReset: "Resetting the password failed",
                logoutEverywhere: "Logging the user out on all devices failed",
                delete: "Deleting the user failed",
                create: "Creating the user failed",
                save: "Updating the user failed",
            },
            mfa: {
                title: "Two-factor authentication",
                active: "Active",
                inactive: "Inactive",
                defaultMethod: "Default method",
                email: "Email",
                apps: "TOTP apps",
                noApps: "No TOTP apps configured",
                verified: "Verified",
                unverified: "Not verified",
                lastUsed: "Last used: {date}",
                neverUsed: "Not used yet",
                removeApp: "Remove app {app}",
                removeAppConfirm: {
                    header: "Remove TOTP app",
                    message: "Remove app {app}? The user will be logged out on all devices and notified by email.",
                },
                success: {
                    appRemoved: "TOTP app removed",
                },
                error: {
                    load: "The two-factor settings could not be loaded",
                    removeApp: "Removing the TOTP app failed",
                },
            },
            tempPassword: {
                label: "The temporary password is:",
                warning: "This password will only be shown once. Please note it down.",
                copyPassword: "Copy password to clipboard",
            },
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
            twoFactorAuth: {
                header: "Two-Factor Authentication",
                twoFactorAuthRule: "Two-factor authentication rule",
                rules: {
                    optional: {
                        label: "Optional",
                        description: "Each user can enable or disable two-factor authentication themselves.",
                    },
                    administrators: {
                        label: "Required for administrators",
                        description: "Users with the administrator role must use two-factor authentication. It is optional for everyone else.",
                    },
                    required: {
                        label: "Required for everyone",
                        description: "All users must use two-factor authentication.",
                    },
                },
                success: "The two-factor authentication rule has been saved.",
                error: "The two-factor authentication rule could not be saved.",
            },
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
                activeDeficiencies: 'Active Deficiencies',
                attendanceStatus: {
                    inspected: 'Inspected',
                    excused: 'Excused',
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
        stepUp: {
            header: "Confirm your identity",
            confirm: "Confirm",
            error: "The confirmation failed. Please try again.",
            totp: {
                message: "Enter the current code from your authenticator app to continue. You will not be asked again for 15 minutes.",
                label: "Code",
            },
            password: {
                message: "Enter your password to continue. You will not be asked again for 15 minutes.",
                label: "Password",
            },
        },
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
    emails: {
        layout: {
            footerNote: "This email was sent automatically. Please do not reply to it.",
        },
        emailToken: {
            subject: "Your verification code",
            heading: "Your verification code",
            body: "Your verification code is:",
            validity: "The code is valid for 10 minutes.",
        },
        refreshTokenReuseConfirmed: {
            subject: "Security alert: refresh token reuse confirmed",
            heading: "Refresh token reuse confirmed",
            line1: "A second holder of a refresh token chain was confirmed. Someone else most likely holds a copy of the user's cookies.",
            user: "User",
            organisation: "Organisation",
            tokenFamily: "Token family",
            trigger: "Detected by",
            triggers: {
                successorUsed: "rotated token presented after its successor was already used",
                escalation: "token of a family revoked as suspected reuse presented",
            },
            time: "Time",
            line2: "The token family and its session were revoked. The user was not notified.",
            line3: "Please review the audit log (action REFRESH_ACCESS_TOKEN) and contact the user if necessary.",
        },
        userBlocked: {
            user: {
                subject: "Your UniformAdmin account has been blocked",
                heading: "Account blocked",
                line1: "Hello {name},",
                line2: "Your UniformAdmin account has been blocked temporarily due to suspicious activities.",
                line3: "Please contact your administrator for more information and to restore access.",
                closing: "Your UniformAdmin Team",
            },
            administrator: {
                subject: "User account {name} has been blocked",
                heading: "Account blocked",
                line1: "Hello Admin,",
                line2: "The user account {name} has been blocked due to suspicious activities.",
                line3: "Please review the account and contact the user for further information.",
                closing: "Your UniformAdmin Team",
            },
        },
        passwordReset: {
            subject: "Reset your password",
            heading: "Password Reset Request",
            body: "Click the link below to reset your password. The link expires in 1 hour.",
            validity: "If you did not request this password reset, please let us know right away.",
            linkText: "Reset my password",
        },
        passwordChanged: {
            subject: "Your password has been changed",
            heading: {
                reset: "Password Reset",
                change: "Password Changed",
            },
            greeting: "Hello {name},",
            body: {
                reset: "The password for your UniformAdmin account was successfully reset. If you did not initiate this action yourself, please contact your administrator immediately.",
                change: "The password for your UniformAdmin account was just successfully changed by you.",
            },
            securityNotice: "If you did not make this change, please contact your administrator immediately or secure your email account.",
        },
        newLogin: {
            subject: "New login to your account",
            heading: "New login",
            greeting: "Hello {name},",
            body: "Your UniformAdmin account was just signed in on a device or browser that has not been used with your account before.",
            time: "Time",
            browser: "Browser",
            os: "Operating system",
            unknown: "Unknown",
            ifNotYou: "If this was you, you can ignore this email.",
            securityNotice: "If this was not you, change your password immediately and log out on all other devices in your profile.",
        },
        mfaAppRemovedByAdmin: {
            subject: "Change to your two-factor authentication",
            heading: "TOTP app removed",
            greeting: "Hello {name},",
            body: "An administrator removed a TOTP app from your UniformAdmin account. It can no longer be used to log in.",
            app: "App",
            time: "Time",
            admin: "Administrator",
            sessionsEnded: "All your sessions were ended. Please log in again. You can receive the verification code by email.",
            securityNotice: "If you did not expect this change, please contact your administrator immediately.",
        },
        passwordCompromised: {
            subject: "Security notice: failed login to your account",
            heading: "Was this you?",
            greeting: "Hello {name},",
            body: "Your password was entered correctly, but the second factor failed repeatedly. If this was not you, change your password.",
            securityNotice: "If you are not able to change your password, please contact your administrator immediately.",
        },
        inspectionReview: {
            subject: "Uniform inspection finished: {name}",
            heading: "Uniform inspection finished",
            body: "The uniform inspection {name} was finished successfully. The report is attached as an Excel file.",
            name: "Name",
            date: "Date",
            timeStart: "Start time",
            timeEnd: "End time",
            cadetsInspected: "Persons inspected",
            cadetsMissing: "Not present",
            cadetsDeregistered: "Deregistered",
            activeDeficiencies: "Active deficiencies",
            newDeficiencies: "New deficiencies",
            resolvedDeficiencies: "Resolved deficiencies",
        },
    },
    profile: {
        security: "Security",
        accountInfo: {
            title: "Account Information",
            name: "Name",
            username: "Username",
            email: "E-Mail",
            role: "Role",
            organisation: "Organisation",
            active: "Active",
            password: {
                title: "Password",
                changeButton: "Change Password",
            },
        },
        twoFactor: {
            title: "Two-Factor Authentication",
            active: "Active",
            enabled: "2FA enabled",
            disabled: "2FA disabled",
            enableToggle: "Activate",
            disableToggle: "Deactivate",
            confirmDisable: {
                header: "Deactivate two-factor authentication",
                message: "Are you sure you want to deactivate two-factor authentication? This will reduce the security of your account.",
            },
            confirmRemoveApp: {
                header: "Remove TOTP app",
                message: "Are you sure you want to remove this TOTP app? You will no longer be able to use it for authentication.",
            },
            apps: {
                title: "TOTP Apps",
                remove: "Remove",
                noApps: "No TOTP apps configured",
                addNew: "Add TOTP App",
            },
            addApp: {
                header: "Add TOTP App",
                success: "TOTP app added successfully",
                name: {
                    message: "Enter a name to identify the app:",
                    label: "App name",
                },
                scan: {
                    message: "Scan the QR code with your authenticator app (e.g. Google Authenticator, Authy):",
                },
                verify: {
                    message: "Enter the code shown by your authenticator app to verify the setup:",
                    label: "Code",
                    confirm: "Verify",
                },
            },
            defaultMethod: {
                title: "Default method",
                email: "E-Mail",
                changed: "Default method changed successfully",
            },
            errors: {
                toggleFailed: "Failed to update two-factor authentication",
                removeFailed: "Failed to remove TOTP app",
                addFailed: "Failed to add TOTP app. Please try again.",
                cancelFailed: "Failed to remove the unverified TOTP app. Please check your TOTP apps.",
                defaultMethodFailed: "Failed to update default method",
            },
        },
        devices: {
            title: "Trusted Devices",
            noDevices: "No trusted devices",
            lastUsed: "Last used",
            addedOn: "Added on",
            logoutOthers: "Log out from all other devices",
            logoutOthersConfirm: {
                header: "Log out from all other devices",
                message: "Are you sure? All other devices will be logged out. You stay logged in on this device.",
            },
            logoutOthersSuccess: "Logged out on all other devices",
            logoutOthersFailed: "The other devices could not be logged out. Please try again.",
            inactive: "Inactive",
        },
        changePassword: {
            title: "Change Password",
            currentPassword: "Current Password",
            newPassword: "New Password",
            confirmPassword: "Confirm New Password",
            submit: "Change Password",
            cancel: "Cancel",
            success: "Password changed successfully.",
            error: {
                invalidCurrentPassword: "The current password is incorrect.",
                tooManyRequests: "Too many failed attempts. Please try again later.",
                unknown: "An error occurred while changing your password. Please try again.",
            },
            newPasswordError: {
                invalid: "The new password does not meet the requirements.",
                rules: {
                    minLength: "At least 8 characters",
                    uppercase: "At least one uppercase letter",
                    lowercase: "At least one lowercase letter",
                    number: "At least one number",
                },
            },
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
                errors: {
                    toggleTask: "An error occurred while changing the checklist item",
                    completeProcess: "An error occurred while completing the exit process",
                    withdrawMaterial: "An error occurred while withdrawing the material",
                    withdrawUniform: "An error occurred while withdrawing the uniform",
                }
            },
        },
    },
} as const;
